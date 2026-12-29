'use strict'
require('dotenv').config()
const dns = require('dns')

async function buildSeedListUri(uri) {
  const match = uri.match(/^mongodb\+srv:\/\/([^@]+)@([^/?]+)/i)
  const [, credentials, srvHost] = match

  const resolver = new dns.Resolver({ timeout: 8000, tries: 2 })
  resolver.setServers(['1.1.1.1', '8.8.8.8'])

  const srvRecords = await new Promise((res, rej) =>
    resolver.resolveSrv('_mongodb._tcp.' + srvHost, (e, r) => e ? rej(e) : res(r))
  )
  console.log('Raw SRV records:', srvRecords.map(r => r.name + ':' + r.port))

  // CNAME resolution step
  const hosts = []
  for (const record of srvRecords) {
    console.log('Following CNAME for:', record.name)
    const resolved = await followCname(resolver, record.name)
    console.log('  -> resolved to:', resolved)
    hosts.push(`${resolved}:${record.port}`)
  }

  const txtRecords = await new Promise((res) =>
    resolver.resolveTxt(srvHost, (e, r) => res(e ? [] : r))
  )
  const txt = txtRecords.map(r => r.join('')).join('')
  const authSource = (txt.match(/authSource=([^&]+)/i) || [])[1] || 'admin'
  const replicaSet = (txt.match(/replicaSet=([^&]+)/i) || [])[1]

  const params = [`tls=true`, `authSource=${authSource}`, `retryWrites=true`, `w=majority`]
  if (replicaSet) params.push(`replicaSet=${replicaSet}`)

  const result = `mongodb://${credentials}@${hosts.join(',')}?${params.join('&')}`
  console.log('\nBuilt URI (redacted):', result.replace(/:([^@]+)@/, ':***@'))
  return result
}

async function followCname(resolver, host) {
  let current = host
  for (let i = 0; i < 5; i++) {
    const next = await new Promise((resolve) =>
      resolver.resolveCname(current, (err, r) => {
        if (err) console.log('    CNAME lookup for', current, 'failed:', err.code)
        resolve(err ? null : r?.[0])
      })
    )
    if (!next || !/\.mongodb\.net$/i.test(next)) return current
    current = next
  }
  return current
}

buildSeedListUri(process.env.MONGODB_URI)
  .then(() => console.log('\nDone'))
  .catch(e => { console.error('ERROR:', e.message); process.exit(1) })
