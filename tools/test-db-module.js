'use strict'
require('dotenv').config()
const { connect, disconnect, getDb } = require('../src/config/database')

async function main() {
  console.log('Calling connect()...')
  await connect()
  console.log('connect() resolved — calling ping...')
  const r = await getDb().command({ ping: 1 })
  console.log('PING:', r.ok)
  const pc = await getDb().collection('products').countDocuments()
  const bc = await getDb().collection('bills').countDocuments()
  console.log('Products:', pc, '  Bills:', bc)
  await disconnect()
  console.log('SUCCESS')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
