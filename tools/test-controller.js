'use strict'
require('dotenv').config()
const { connect, disconnect } = require('../src/config/database')
const { createBillHandler } = require('../src/controllers/bills.controller')

// Minimal mock req/res to surface the actual error
function mockReq(body) {
  return { body, params: {}, query: {} }
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(data) { this.body = data; return this },
  }
  return res
}

async function main() {
  await connect()
  console.log('Connected.')

  const req = mockReq({
    customerName: 'Priya',
    whatsappNumber: '9876543210',
    items: [
      { name: 'Clutcher', size: '-', mrp: 50, sellingPrice: 35, purchasePrice: 0, quantity: 2, total: 70, isCustom: true },
      { name: 'Soap', size: '-', mrp: 30, sellingPrice: 25, purchasePrice: 0, quantity: 1, total: 25, isCustom: true },
    ],
  })

  const res = mockRes()

  await createBillHandler(req, res, (err) => {
    console.error('next(err) called:', err?.message, '\n', err?.stack)
  })

  console.log('Response status:', res.statusCode)
  console.log('Response body:', JSON.stringify(res.body, null, 2))

  // Clean up if bill was created
  if (res.body?.data?.billNumber) {
    const { getDb } = require('../src/config/database')
    await getDb().collection('bills').deleteOne({ billNumber: res.body.data.billNumber })
    console.log('Cleaned up:', res.body.data.billNumber)
  }

  await disconnect()
}

main().catch(e => { console.error('UNCAUGHT:', e.message, '\n', e.stack); process.exit(1) })
