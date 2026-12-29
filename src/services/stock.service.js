'use strict'

/**
 * stock.service.js
 *
 * Stock management operations.
 * Delegates to products.service to keep the update logic in one place.
 */

const { decrementStock, updateProduct, getProductById } = require('./products.service')

/**
 * Decrement a product's stock by the requested quantity.
 * Refuses if stock would go negative (matches the Windows app rule).
 */
async function decrementProductStock(productId, quantity) {
  if (!productId) throw new Error('Product ID is required.')

  const qty = Number(quantity)
  if (!Number.isInteger(qty) || qty < 1) {
    throw new Error('Quantity must be a positive integer.')
  }

  return decrementStock(productId, qty)
}

/**
 * Direct stock update (admin-only override — e.g. inventory correction).
 * Sets stock to an absolute value rather than a relative decrement.
 * Validates that the new value is non-negative.
 */
async function setProductStock(productId, newStock) {
  if (!productId) throw new Error('Product ID is required.')

  const qty = Number(newStock)
  if (!Number.isFinite(qty) || qty < 0 || !Number.isInteger(qty)) {
    throw new Error('Stock must be a non-negative integer.')
  }

  return updateProduct(productId, { stock: qty })
}

/**
 * Fetch the current stock level for a single product.
 */
async function getProductStock(productId) {
  if (!productId) throw new Error('Product ID is required.')
  const product = await getProductById(productId)
  if (!product) throw new Error('Product not found.')
  return { id: product.id, name: product.name, stock: product.stock }
}

module.exports = { decrementProductStock, setProductStock, getProductStock }
