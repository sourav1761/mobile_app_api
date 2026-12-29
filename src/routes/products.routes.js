'use strict'

const express = require('express')
const { listProducts, getProduct } = require('../controllers/products.controller')

const router = express.Router()

// GET /api/products?search=<query>
router.get('/', listProducts)

// GET /api/products/:id
router.get('/:id', getProduct)

module.exports = router
