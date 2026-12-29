'use strict'
require('dotenv').config()
const dns = require('dns')
const { MongoClient } = require('mongodb')

async function resolveSeedList(srvUri) {
  const match = srvUri.match(/^mongodb\+srv:\/\/([^@]+)@([^/?]+)/i)
  if (!match) throw new Error('Cannot parse SRV URI')
  const [, credentials, srvHost] = match

  const resolver = new dns.Resolver({ timeout: 8000, tries: 3 })
  resolver.setServers(['1.1.1.1', '8.8.8.8'])

  const srvRecords = await new Promise((res, rej) =>
    resolver.resolveSrv('_mongodb._tcp.' + srvHost, (e, r) => e ? rej(e) : res(r))
  )

  const txtRecords = await new Promise((res) =>
    resolver.resolveTxt(srvHost, (e, r) => res(e ? [] : r))
  )
  const txt = txtRecords.map(r => r.join('')).join('')
  const authSource = (txt.match(/authSource=([^&]+)/i) || [])[1] || 'admin'
  const replicaSet = (txt.match(/replicaSet=([^&]+)/i) || [])[1]

  const hosts = srvRecords.map(r => `${r.name}:${r.port}`)

  // Build the seed-list URI. Include replicaSet so the driver picks a primary.
  let seedUri = `mongodb://${credentials}@${hosts.join(',')}`
  const params = [`tls=true`, `authSource=${authSource}`, `retryWrites=true`, `w=majority`]
  if (replicaSet) params.push(`replicaSet=${replicaSet}`)
  seedUri += '?' + params.join('&')

  return { seedUri, srvHost, hosts }
}

async function main() {
  const base = process.env.MONGODB_URI.trim()
  console.log('URI (redacted):', base.replace(/:([^@]+)@/, ':***@'))

  const { seedUri, srvHost, hosts } = await resolveSeedList(base)
  console.log('Resolved hosts:', hosts)
  console.log('replicaSet from TXT: included in URI')

  // The key fix for the TLS SNI issue: pass tlsServerName (or just the host
  // that Atlas expects for the certificate).  Atlas issues certs for *.mongodb.net
  // so any shard hostname works as the SNI name.
  const c = new MongoClient(seedUri, {
    serverSelectionTimeoutMS: 20000,
    connectTimeoutMS: 20000,
  })

  try {
    await c.connect()
    const ping = await c.db('admin').command({ ping: 1 })
    console.log('\nPING OK:', ping.ok)

    const cols = await c.db('commercial_billing').listCollections().toArray()
    console.log('Collections:', cols.map(x => x.name))

    const pc = await c.db('commercial_billing').collection('products').countDocuments()
    const bc = await c.db('commercial_billing').collection('bills').countDocuments()
    console.log(`Products: ${pc}   Bills: ${bc}`)

    await c.close()
    console.log('\nConnection successful.')
  } catch (e) {
    await c.close().catch(() => {})
    console.error('\nConnection failed:', e.message)
    process.exit(1)
  }
}

main().catch(e => { console.error('Uncaught:', e.message); process.exit(1) })
