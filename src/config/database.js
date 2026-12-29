/**
 * database.js
 *
 * Single MongoClient shared across the whole process.
 * Compatible with the Windows Electron application: same cluster, same
 * database name, same collections — no new databases or collections are
 * created here.
 *
 * DNS fall-back mirrors the Windows application's approach: when
 * mongodb+srv:// SRV lookups fail (e.g. some cloud environments), the
 * function resolves the cluster hosts through public DNS and builds a plain
 * seed-list URL to reconnect.
 */

'use strict'

const { MongoClient } = require('mongodb')
const dns = require('dns')

const DB_NAME = process.env.DB_NAME || 'commercial_billing'

let client = null
let isConnected = false

// ─── DNS fall-back helpers (same logic as the Windows app) ───────────────────

async function resolveSrv(host) {
  const resolver = new dns.Resolver({ timeout: 8000, tries: 2 })
  resolver.setServers(['1.1.1.1', '8.8.8.8'])

  return new Promise((resolve, reject) =>
    resolver.resolveSrv(`_mongodb._tcp.${host}`, (err, records) =>
      err ? reject(err) : resolve({ records, resolver })
    )
  )
}

async function resolveTxt(resolver, host) {
  return new Promise((resolve) =>
    resolver.resolveTxt(host, (err, records) =>
      resolve(err ? [] : records)
    )
  )
}

async function buildSeedListUri(uri) {
  const match = uri.match(/^mongodb\+srv:\/\/([^@]+)@([^/?]+)/i)
  if (!match) throw new Error('Unsupported connection URL format.')

  const [, credentials, srvHost] = match
  const { records, resolver } = await resolveSrv(srvHost)

  // Use the SRV hostnames directly — do NOT follow CNAMEs.
  // Atlas SRV records already point to the correct public hostnames
  // (*.73unz5t.mongodb.net).  Following CNAMEs resolves to internal
  // Atlas infrastructure hostnames (*.bmkjo.mongodb.net) that reject
  // direct external connections.
  const hosts = records.map(r => `${r.name}:${r.port}`)

  const txtRecords = await resolveTxt(resolver, srvHost)
  const txtOptions = txtRecords.map(r => r.join('')).join('')
  const authSource = (txtOptions.match(/authSource=([^&]+)/i) || [])[1] || 'admin'
  const replicaSet = (txtOptions.match(/replicaSet=([^&]+)/i) || [])[1]

  const params = [`tls=true`, `authSource=${authSource}`, `retryWrites=true`, `w=majority`]
  if (replicaSet) params.push(`replicaSet=${replicaSet}`)

  return `mongodb://${credentials}@${hosts.join(',')}?${params.join('&')}`
}

// ─── Connection ───────────────────────────────────────────────────────────────

async function connectWithUri(uri, timeoutMs = 15000) {
  const c = new MongoClient(uri, {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
  })
  await c.connect()
  await c.db('admin').command({ ping: 1 })
  return c
}

async function connect() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI environment variable is not set.')

  // Try the native +srv path with a short timeout.  On machines where the
  // system DNS resolver blocks querySrv (e.g. some Windows / cloud setups),
  // the native attempt will fail fast and we fall through to the public-DNS
  // seed-list fallback that the Windows Electron application also uses.
  let srvError = null
  if (/\+srv/i.test(uri)) {
    try {
      client = await connectWithUri(uri, 8000) // short timeout for first try
    } catch (err) {
      srvError = err
    }
  }

  if (!client) {
    // Always attempt the public-DNS fallback for +srv URIs, regardless of
    // the error type — the native resolver on this machine is unreliable.
    if (/\+srv/i.test(uri)) {
      const fallbackUri = await buildSeedListUri(uri)
      client = await connectWithUri(fallbackUri, 20000)
    } else {
      // Non-srv URI failed on the first attempt — rethrow original error.
      throw srvError
    }
  }

  isConnected = true
  client.on('close', () => { isConnected = false })
  client.on('error', () => { isConnected = false })
  console.log(`[DB] Connected to MongoDB — database: ${DB_NAME}`)
}

async function disconnect() {
  if (client) {
    await client.close().catch(() => {})
    client = null
    isConnected = false
  }
}

// ─── Accessors ────────────────────────────────────────────────────────────────

function getClient() {
  if (!client || !isConnected) {
    throw new Error('Database is not connected.')
  }
  return client
}

function getDb() {
  return getClient().db(DB_NAME)
}

function getStatus() {
  return { connected: isConnected, database: DB_NAME }
}

module.exports = { connect, disconnect, getClient, getDb, getStatus }
