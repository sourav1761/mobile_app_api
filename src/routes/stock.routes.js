'use strict'

const express = require('express')
const { listStock, updateStock, getStock } = require('../controllers/stock.controller')

const router = express.Router()

// GET /api/stock
router.get('/', listStock)

// GET /api/stock/:productId
router.get('/:productId', getStock)

// POST /api/stock/update
router.post('/update', updateStock)

module.exports = router
