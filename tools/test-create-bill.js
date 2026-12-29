'use strict'
require('dotenv').config()
const { connect, disconnect } = require('../src/config/database')
const { createBill } = require('../src/services/bills.service')

async function main() {
  await connect()
  console.log('Connected.')

  const bill = await createBill({
    customerName: 'Test Customer',
    whatsappNumber: '9876543210',
    items: [
      { name: 'Clutcher', size: '-', mrp: 50, sellingPrice: 35, purchasePrice: 0, quantity: 2, total: 70, isCustom: true },
      { name: 'Soap',     size: '-', mrp: 30, sellingPrice: 25, purchasePrice: 0, quantity: 1, total: 25, isCustom: true },
    ],
  })

  console.log('Created bill:', JSON.stringify(bill, null, 2))

  // Clean up
  const { getDb } = require('../src/config/database')
  await getDb().collection('bills').deleteOne({ billNumber: bill.billNumber })
  console.log('Cleaned up test bill:', bill.billNumber)

  await disconnect()
}

main().catch(e => { console.error('FAILED:', e.message, '\n', e.stack); process.exit(1) })
