'use strict'

/**
 * products.service.js
 *
 * Direct MongoDB operations on the 'products' collection.
 *
 * Collection & field names are taken verbatim from the Windows Electron
 * application (electron/database/mongodb.cjs).  Do NOT rename fields.
 *
 * Product document shape (as used by the Windows app):
 * {
 *   id: string          — custom string identifier (NOT MongoDB _id)
 *   name: string
 *   artNumber: string
 *   size: string
 *   category: string
 *   purchasePrice: number
 *   sellingPrice: number
 *   mrp: number
 *   profitPercent: number
 *   stock: number
 *   initialStock: number
 *   qrCode: string
 * }
 */

const { getDb } = require('../config/database')

const COLLECTION = 'products'

/** Build a text-search filter for name, artNumber (SKU) and qrCode (barcode). */
function buildSearchFilter(query) {
  if (!query || !query.trim()) return {}
  const regex = new RegExp(query.trim(), 'i')
  return { $or: [{ name: regex }, { artNumber: regex }, { qrCode: regex }] }
}

/**
 * Return all products, optionally filtered by a search query.
 * Sorted newest-first (matching the Windows app's getAllProducts sort).
 * _id is excluded from all responses to avoid leaking internal ObjectIds.
 */
async function getAllProducts(searchQuery) {
  const filter = buildSearchFilter(searchQuery)
  return getDb()
    .collection(COLLECTION)
    .find(filter, { projection: { _id: 0 } })
    .sort({ _id: -1 })
    .toArray()
}

/**
 * Fetch a single product by its custom string `id` field.
 * Returns null when not found (the caller decides the HTTP status).
 */
async function getProductById(id) {
  if (!id) throw new Error('Product ID is required.')
  return getDb()
    .collection(COLLECTION)
    .findOne({ id }, { projection: { _id: 0 } })
}

/**
 * Return a lightweight stock snapshot for every product:
 * { id, name, stock, category }.
 */
async function getAllStock() {
  return getDb()
    .collection(COLLECTION)
    .find({}, { projection: { _id: 0, id: 1, name: 1, stock: 1, category: 1 } })
    .sort({ name: 1 })
    .toArray()
}

/**
 * Atomically decrement product stock, refusing when stock < quantity.
 * Mirrors decrementStock() in the Windows application.
 */
async function decrementStock(id, quantity) {
  if (!id) throw new Error('Product ID is required.')
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Error('Quantity must be a positive integer.')
  }

  const result = await getDb()
    .collection(COLLECTION)
    .updateOne(
      { id, stock: { $gte: quantity } },
      { $inc: { stock: -quantity } }
    )

  if (result.matchedCount === 0) {
    throw new Error('Product not found or insufficient stock.')
  }

  return getProductById(id)
}

/**
 * Update arbitrary fields on a product.
 * Used by the stock-update endpoint.
 */
async function updateProduct(id, fields) {
  if (!id || !fields) throw new Error('Invalid product update request.')
  const result = await getDb()
    .collection(COLLECTION)
    .updateOne({ id }, { $set: fields })

  if (result.matchedCount === 0) throw new Error('Product not found.')
  return getProductById(id)
}

module.exports = {
  getAllProducts,
  getProductById,
  getAllStock,
  decrementStock,
  updateProduct,
}
