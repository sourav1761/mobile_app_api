'use strict'

const express = require('express')
const {
  listBills,
  getLastBillHandler,
  getBillByNumberHandler,
  createBillHandler,
} = require('../controllers/bills.controller')

const router = express.Router()

// GET /api/bills/last — must be declared BEFORE /:billNumber
router.get('/last', getLastBillHandler)

// GET /api/bills?limit=<n>
router.get('/', listBills)

// GET /api/bills/:billNumber
router.get('/:billNumber', getBillByNumberHandler)

// POST /api/bills
router.post('/', createBillHandler)

module.exports = router
