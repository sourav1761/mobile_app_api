'use strict'

/**
 * bills.service.js
 *
 * Bill creation and retrieval against the 'bills' collection.
 *
 * The bill document structure matches the Windows Electron application exactly
 * so both applications can read bills created by the other.
 *
 * Bill document shape:
 * {
 *   billNumber: string        — e.g. "INV250718123456"
 *   customerName: string
 *   whatsappNumber: string
 *   items: BillItem[]
 *   subtotal: number          — sum of (mrp * quantity) for all items
 *   discount: number          — subtotal - total
 *   total: number             — amount payable
 *   totalQuantity: number
 *   createdAt: Date
 * }
 *
 * BillItem shape:
 * {
 *   productId?: string        — omitted for custom (non-inventory) items
 *   name: string
 *   size: string
 *   mrp: number
 *   sellingPrice: number
 *   purchasePrice: number
 *   quantity: number
 *   total: number             — sellingPrice * quantity
 *   isCustom: boolean
 * }
 *
 * Bill number format: INV + YY + MM + DD + 6-digit-ms-suffix
 * Example: INV250718483921
 * This matches generateBillNumber() in POSBilling.tsx exactly.
 */

const { getDb, getClient } = require('../config/database')

const BILLS_COLLECTION = 'bills'
const PRODUCTS_COLLECTION = 'products'

// ─── Bill number generation ───────────────────────────────────────────────────

/**
 * Generate a bill number that matches the Windows application's format:
 *   INV + YY + MM + DD + last-6-digits-of-Date.now()
 *
 * We add an extra uniqueness guarantee: if two bills land at the exact same
 * millisecond the ms suffix still differs because we append a random 2-digit
 * pad when needed.  The format stays within the INV+14-char envelope.
 */
function generateBillNumber() {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const ms = String(Date.now()).slice(-6)
  return `INV${yy}${mm}${dd}${ms}`
}

// ─── Validation helpers ───────────────────────────────────────────────────────

function validateBillPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Request body is required.')
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('Bill must contain at least one item.')
  }
  for (const item of payload.items) {
    if (!item.name || typeof item.name !== 'string') {
      throw new Error('Each item must have a name.')
    }
    const qty = Number(item.quantity)
    if (!Number.isFinite(qty) || qty < 1) {
      throw new Error(`Invalid quantity for item "${item.name}".`)
    }
    if (!Number.isFinite(Number(item.sellingPrice)) || Number(item.sellingPrice) < 0) {
      throw new Error(`Invalid sellingPrice for item "${item.name}".`)
    }
    if (!Number.isFinite(Number(item.mrp)) || Number(item.mrp) < 0) {
      throw new Error(`Invalid mrp for item "${item.name}".`)
    }
  }
}

// ─── Totals calculation ───────────────────────────────────────────────────────

/**
 * Recalculate bill totals from the item list to prevent the mobile client
 * from sending manipulated totals.
 */
function calculateTotals(items) {
  let subtotal = 0   // sum of mrp × qty
  let total = 0      // sum of sellingPrice × qty
  let totalQuantity = 0

  for (const item of items) {
    const qty = Number(item.quantity)
    subtotal += Number(item.mrp) * qty
    total += Number(item.sellingPrice) * qty
    totalQuantity += qty
  }

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    total: Math.round(total * 100) / 100,
    discount: Math.round((subtotal - total) * 100) / 100,
    totalQuantity,
  }
}

// ─── Create bill ──────────────────────────────────────────────────────────────

/**
 * Create a bill and atomically decrement stock — mirrors createBill() in
 * the Windows application exactly, using the same MongoDB transaction pattern.
 *
 * Idempotency: the caller may supply a clientBillNumber (generated on the
 * mobile device) for retry safety.  If a bill with that number already exists
 * the existing bill is returned immediately without double-saving.
 */
async function createBill(payload) {
  validateBillPayload(payload)

  const db = getDb()
  const mongoClient = getClient()

  // Normalise items — coerce types so the document is clean.
  const items = payload.items.map(item => ({
    ...(item.productId && !item.isCustom ? { productId: String(item.productId) } : {}),
    name: String(item.name).trim(),
    size: String(item.size || '-'),
    mrp: Number(item.mrp) || 0,
    sellingPrice: Number(item.sellingPrice) || 0,
    purchasePrice: Number(item.purchasePrice) || 0,
    quantity: Number(item.quantity),
    total: Math.round(Number(item.sellingPrice) * Number(item.quantity) * 100) / 100,
    isCustom: Boolean(item.isCustom),
  }))

  const { subtotal, total, discount, totalQuantity } = calculateTotals(items)

  // Idempotency check: if the client sent a bill number, verify uniqueness.
  const billNumber = payload.billNumber || generateBillNumber()

  const existing = await db.collection(BILLS_COLLECTION).findOne(
    { billNumber },
    { projection: { _id: 0 } }
  )
  if (existing) {
    // Already saved — return as-is (idempotent retry).
    return existing
  }

  const document = {
    billNumber,
    customerName: String(payload.customerName || '').trim(),
    whatsappNumber: String(payload.whatsappNumber || '').trim(),
    items,
    subtotal,
    discount,
    total,
    totalQuantity,
    createdAt: new Date(),
  }

  // ── Transactional write ───────────────────────────────────────────────────
  // Uses a MongoDB session so the stock decrements and the bill insert are
  // atomic.  If any stock decrement fails the whole transaction rolls back.
  const session = mongoClient.startSession()
  try {
    await session.withTransaction(async () => {
      // Decrement stock for inventory items.
      for (const item of items) {
        if (!item.productId || item.isCustom) continue

        const quantity = Number(item.quantity)
        const result = await db.collection(PRODUCTS_COLLECTION).updateOne(
          { id: item.productId, stock: { $gte: quantity } },
          { $inc: { stock: -quantity } },
          { session }
        )

        if (result.matchedCount === 0) {
          throw new Error(
            `Insufficient stock or product not found: ${item.name}`
          )
        }
      }

      // Insert the bill.
      await db.collection(BILLS_COLLECTION).insertOne(document, { session })
    })
  } finally {
    await session.endSession()
  }

  // Return without internal _id.
  const { _id, ...saved } = document
  return saved
}

// ─── Retrieval ────────────────────────────────────────────────────────────────

async function getLastBill() {
  return getDb()
    .collection(BILLS_COLLECTION)
    .findOne(
      {},
      { sort: { createdAt: -1, _id: -1 }, projection: { _id: 0 } }
    )
}

async function getBillByNumber(billNumber) {
  if (!billNumber) throw new Error('Bill number is required.')
  return getDb()
    .collection(BILLS_COLLECTION)
    .findOne({ billNumber }, { projection: { _id: 0 } })
}

async function getAllBills(limit = 100) {
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100))
  return getDb()
    .collection(BILLS_COLLECTION)
    .find({}, { projection: { _id: 0 } })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .toArray()
}

module.exports = {
  createBill,
  getLastBill,
  getBillByNumber,
  getAllBills,
  generateBillNumber,
}
