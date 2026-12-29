'use strict'

const { getAllProducts, getProductById } = require('../services/products.service')
const { success, notFound, badRequest } = require('../utils/response')

async function listProducts(req, res, next) {
  try {
    const { search } = req.query
    const products = await getAllProducts(search)
    return success(res, { products, count: products.length })
  } catch (err) {
    return next(err)
  }
}

async function getProduct(req, res, next) {
  try {
    const { id } = req.params
    if (!id || !id.trim()) return badRequest(res, 'Product ID is required.')

    const product = await getProductById(id.trim())
    if (!product) return notFound(res, `Product not found: ${id}`)

    return success(res, product)
  } catch (err) {
    return next(err)
  }
}

module.exports = { listProducts, getProduct }
