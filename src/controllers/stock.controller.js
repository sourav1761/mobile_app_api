'use strict'

const {
  decrementProductStock,
  setProductStock,
  getProductStock,
} = require('../services/stock.service')

const { getAllStock } = require('../services/products.service')

const { success, badRequest, notFound } = require('../utils/response')

async function listStock(req, res, next) {
  try {
    const stock = await getAllStock()
    return success(res, { stock, count: stock.length })
  } catch (err) {
    return next(err)
  }
}

async function updateStock(req, res, next) {
  try {
    const { productId, quantity, operation } = req.body

    if (!productId || typeof productId !== 'string') {
      return badRequest(res, 'productId is required.')
    }

    if (quantity === undefined || quantity === null) {
      return badRequest(res, 'quantity is required.')
    }

    // operation: 'decrement' (default) or 'set'
    const op = (operation || 'decrement').toLowerCase()

    if (op === 'decrement') {
      const updated = await decrementProductStock(productId, quantity)
      if (!updated) return notFound(res, `Product not found: ${productId}`)
      return success(res, updated)
    }

    if (op === 'set') {
      const updated = await setProductStock(productId, quantity)
      if (!updated) return notFound(res, `Product not found: ${productId}`)
      return success(res, updated)
    }

    return badRequest(res, 'operation must be "decrement" or "set".')
  } catch (err) {
    if (err.message && /not found|insufficient|must be/i.test(err.message)) {
      return res.status(
        /insufficient|not found/i.test(err.message) ? 409 : 400
      ).json({ success: false, error: err.message })
    }
    return next(err)
  }
}

async function getStock(req, res, next) {
  try {
    const { productId } = req.params
    if (!productId || !productId.trim()) {
      return badRequest(res, 'productId is required.')
    }
    const data = await getProductStock(productId.trim())
    return success(res, data)
  } catch (err) {
    if (err.message && /not found/i.test(err.message)) {
      return notFound(res, err.message)
    }
    return next(err)
  }
}

module.exports = { listStock, updateStock, getStock }
