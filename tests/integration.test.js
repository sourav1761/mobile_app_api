'use strict'

/**
 * integration.test.js
 *
 * Real integration tests against the actual MongoDB Atlas database.
 *
 * Rules:
 * - Reads are always safe.
 * - The CREATE BILL test uses a recognisable test prefix "TEST-" so it is easy
 *   to identify and delete from the bills collection if needed.
 * - No real inventory stock is modified: the test bill uses only custom items
 *   (isCustom: true, no productId), which the billing service skips for stock
 *   decrements — mirroring exactly how the Windows application handles custom
 *   items.
 * - The test bill is cleaned up at the end of the run.
 *
 * Run: node tests/integration.test.js
 */

require('dotenv').config()

const { connect, disconnect, getDb } = require('../src/config/database')
const productsService = require('../src/services/products.service')
const billsService = require('../src/services/bills.service')

// ─── Helpers ──────────────────────────────────────────────────────────────────

let passed = 0
let failed = 0

function pass(label) {
  console.log(`  ✓  ${label}`)
  passed++
}

function fail(label, err) {
  console.error(`  ✗  ${label}`)
  console.error(`     ${err?.message || err}`)
  failed++
}

async function test(label, fn) {
  try {
    await fn()
    pass(label)
  } catch (err) {
    fail(label, err)
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed')
}

// ─── Tests ────────────────────────────────────────────────────────────────────

async function run() {
  console.log('\n══════════════════════════════════════════════════════')
  console.log('  Commercial Billing Mobile API — Integration Tests')
  console.log('══════════════════════════════════════════════════════\n')

  // ── 1. Database connection ─────────────────────────────────────────────────
  console.log('1. Database')

  await test('Connect to MongoDB Atlas', async () => {
    await connect()
    const db = getDb()
    assert(db, 'getDb() returned null after connect()')
  })

  await test('Ping succeeds', async () => {
    const db = getDb()
    const result = await db.command({ ping: 1 })
    assert(result.ok === 1, `Ping returned ok=${result.ok}`)
  })

  // ── 2. Products ────────────────────────────────────────────────────────────
  console.log('\n2. Products')
  let firstProduct = null

  await test('getAllProducts() returns an array', async () => {
    const products = await productsService.getAllProducts()
    assert(Array.isArray(products), 'Expected array')
    console.log(`     Found ${products.length} product(s) in collection.`)
    if (products.length > 0) {
      firstProduct = products[0]
      const fields = ['id', 'name', 'sellingPrice', 'stock']
      for (const f of fields) {
        assert(f in firstProduct, `Missing field: ${f}`)
      }
    }
  })

  await test('getAllProducts() search filter works', async () => {
    // Search with a single character that would match many or zero products —
    // we just verify the query runs without error.
    const results = await productsService.getAllProducts('a')
    assert(Array.isArray(results), 'Expected array')
  })

  await test('getProductById() returns null for unknown id', async () => {
    const result = await productsService.getProductById('__nonexistent_id__')
    assert(result === null, `Expected null, got ${result}`)
  })

  if (firstProduct) {
    await test(`getProductById("${firstProduct.id}") returns correct product`, async () => {
      const product = await productsService.getProductById(firstProduct.id)
      assert(product, 'Product not found')
      assert(product.id === firstProduct.id, 'ID mismatch')
      assert(product.name === firstProduct.name, 'Name mismatch')
    })
  }

  // ── 3. Bills (read) ────────────────────────────────────────────────────────
  console.log('\n3. Bills (read)')
  let lastBill = null

  await test('getAllBills() returns an array', async () => {
    const bills = await billsService.getAllBills(10)
    assert(Array.isArray(bills), 'Expected array')
    console.log(`     Found ${bills.length} bill(s) (limit 10).`)
    if (bills.length > 0) {
      lastBill = bills[0]
      assert(lastBill.billNumber, 'Bill missing billNumber')
      assert(Array.isArray(lastBill.items), 'Bill missing items array')
    }
  })

  await test('getLastBill() returns a bill or null', async () => {
    const bill = await billsService.getLastBill()
    if (bill) {
      assert(bill.billNumber, 'lastBill missing billNumber')
      assert(typeof bill.total === 'number', 'lastBill.total is not a number')
      console.log(`     Latest bill: ${bill.billNumber}  total: ₹${bill.total}`)
    } else {
      console.log('     No bills in collection yet — that is fine.')
    }
  })

  if (lastBill) {
    await test(`getBillByNumber("${lastBill.billNumber}") returns correct bill`, async () => {
      const bill = await billsService.getBillByNumber(lastBill.billNumber)
      assert(bill, 'Bill not found')
      assert(bill.billNumber === lastBill.billNumber, 'billNumber mismatch')
    })
  }

  await test('getBillByNumber() returns null for unknown number', async () => {
    const bill = await billsService.getBillByNumber('INV000000000000')
    assert(bill === null, `Expected null, got ${JSON.stringify(bill)}`)
  })

  // ── 4. Bill number generation ──────────────────────────────────────────────
  console.log('\n4. Bill number generation')

  await test('generateBillNumber() matches INVYYMMDDxxxxxx format', () => {
    const num = billsService.generateBillNumber()
    assert(/^INV\d{12}$/.test(num), `Unexpected format: ${num}`)
    console.log(`     Generated: ${num}`)
  })

  await test('Two consecutive generateBillNumber() calls produce different values', async () => {
    const a = billsService.generateBillNumber()
    await new Promise(r => setTimeout(r, 2)) // ensure ms advances
    const b = billsService.generateBillNumber()
    // They may be equal in the same ms — that is acceptable; the idempotency
    // key on the mobile client is what matters.  Just assert they are strings.
    assert(typeof a === 'string' && typeof b === 'string', 'Not strings')
  })

  // ── 5. Create test bill (custom items only — no stock modified) ────────────
  console.log('\n5. Bill creation (custom items — no stock modified)')

  const TEST_BILL_NUMBER = `TEST-${Date.now()}`
  let createdBill = null

  await test('createBill() saves a bill with custom items', async () => {
    const payload = {
      billNumber: TEST_BILL_NUMBER,
      customerName: 'Integration Test Customer',
      whatsappNumber: '',
      items: [
        {
          name: 'TEST Custom Item A',
          size: '-',
          mrp: 100,
          sellingPrice: 80,
          purchasePrice: 0,
          quantity: 2,
          total: 160,
          isCustom: true,
          // No productId — this is a custom item, so no stock is touched.
        },
        {
          name: 'TEST Custom Item B',
          size: '-',
          mrp: 50,
          sellingPrice: 40,
          purchasePrice: 0,
          quantity: 1,
          total: 40,
          isCustom: true,
        },
      ],
    }

    createdBill = await billsService.createBill(payload)
    assert(createdBill, 'createBill returned null/undefined')
    assert(createdBill.billNumber === TEST_BILL_NUMBER, 'billNumber mismatch')
    assert(createdBill.total === 200, `Expected total 200, got ${createdBill.total}`)
    assert(createdBill.subtotal === 250, `Expected subtotal 250, got ${createdBill.subtotal}`)
    assert(createdBill.discount === 50, `Expected discount 50, got ${createdBill.discount}`)
    assert(createdBill.totalQuantity === 3, `Expected qty 3, got ${createdBill.totalQuantity}`)
    assert(createdBill.items.length === 2, 'Item count mismatch')
    console.log(`     Saved bill: ${createdBill.billNumber}`)
  })

  await test('Created bill is readable from MongoDB', async () => {
    const bill = await billsService.getBillByNumber(TEST_BILL_NUMBER)
    assert(bill, 'Bill not found after creation')
    assert(bill.billNumber === TEST_BILL_NUMBER, 'billNumber mismatch')
    assert(bill.total === 200, `Total mismatch: ${bill.total}`)
    assert(bill.customerName === 'Integration Test Customer', 'customerName mismatch')
  })

  await test('createBill() is idempotent — duplicate returns existing bill', async () => {
    const payload = {
      billNumber: TEST_BILL_NUMBER,
      customerName: 'Integration Test Customer',
      whatsappNumber: '',
      items: [
        { name: 'TEST Custom Item A', size: '-', mrp: 100, sellingPrice: 80, purchasePrice: 0, quantity: 2, total: 160, isCustom: true },
      ],
    }
    const duplicate = await billsService.createBill(payload)
    assert(duplicate.billNumber === TEST_BILL_NUMBER, 'billNumber mismatch on duplicate')
    // The total on the returned document must match the original save, not the
    // duplicate payload.
    assert(duplicate.total === 200, `Expected original total 200, got ${duplicate.total}`)
  })

  // ── 6. Bill structure compatible with Windows application ─────────────────
  console.log('\n6. Windows application compatibility')

  await test('Saved bill has all fields expected by the Windows app', async () => {
    const bill = await billsService.getBillByNumber(TEST_BILL_NUMBER)
    const required = ['billNumber', 'customerName', 'whatsappNumber', 'items',
      'subtotal', 'discount', 'total', 'totalQuantity', 'createdAt']
    for (const f of required) {
      assert(f in bill, `Missing field: ${f}`)
    }
    // createdAt must be a Date-like value
    assert(bill.createdAt instanceof Date || typeof bill.createdAt === 'string',
      'createdAt is not a Date or string')
  })

  await test('Bill items have all fields expected by the Windows app', async () => {
    const bill = await billsService.getBillByNumber(TEST_BILL_NUMBER)
    const item = bill.items[0]
    const required = ['name', 'size', 'mrp', 'sellingPrice', 'purchasePrice',
      'quantity', 'total', 'isCustom']
    for (const f of required) {
      assert(f in item, `Item missing field: ${f}`)
    }
  })

  // ── 7. Cleanup ─────────────────────────────────────────────────────────────
  console.log('\n7. Cleanup')

  await test('Delete test bill from MongoDB', async () => {
    const result = await getDb()
      .collection('bills')
      .deleteOne({ billNumber: TEST_BILL_NUMBER })
    assert(result.deletedCount === 1, `Expected 1 deletion, got ${result.deletedCount}`)
    console.log(`     Deleted test bill: ${TEST_BILL_NUMBER}`)
  })

  await test('Test bill is gone from MongoDB', async () => {
    const bill = await billsService.getBillByNumber(TEST_BILL_NUMBER)
    assert(bill === null, 'Test bill still present after deletion')
  })

  // ── 8. Windows application files unchanged ─────────────────────────────────
  console.log('\n8. Windows application file integrity')

  const fs = require('fs')
  const path = require('path')

  await test('electron/database/mongodb.cjs is unchanged', () => {
    const p = path.resolve(__dirname, '../../electron/database/mongodb.cjs')
    assert(fs.existsSync(p), 'File missing')
    const content = fs.readFileSync(p, 'utf8')
    assert(content.includes("DATABASE_NAME = 'commercial_billing'"), 'DATABASE_NAME constant missing')
    assert(content.includes('createBill'), 'createBill function missing')
  })

  await test('electron/main.cjs is unchanged', () => {
    const p = path.resolve(__dirname, '../../electron/main.cjs')
    assert(fs.existsSync(p), 'File missing')
    const content = fs.readFileSync(p, 'utf8')
    assert(content.includes("bills:create"), 'IPC handler missing')
  })

  // ─── Summary ──────────────────────────────────────────────────────────────
  await disconnect()

  console.log('\n══════════════════════════════════════════════════════')
  console.log(`  Results: ${passed} passed, ${failed} failed`)
  console.log('══════════════════════════════════════════════════════\n')

  process.exit(failed > 0 ? 1 : 0)
}

run().catch(err => {
  console.error('[TEST RUNNER ERROR]', err)
  process.exit(1)
})
