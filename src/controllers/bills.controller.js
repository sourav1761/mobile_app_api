'use strict'

const {
  createBill,
  getLastBill,
  getBillByNumber,
  getAllBills,
} = require('../services/bills.service')

const { success, created, notFound, badRequest } = require('../utils/response')

async function listBills(req, res, next) {
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 100
    if (!Number.isInteger(limit) || limit < 1) {
      return badRequest(res, 'limit must be a positive integer.')
    }
    const bills = await getAllBills(limit)
    return success(res, { bills, count: bills.length })
  } catch (err) {
    return next(err)
  }
}

async function getLastBillHandler(req, res, next) {
  try {
    const bill = await getLastBill()
    if (!bill) return notFound(res, 'No bills found.')
    return success(res, bill)
  } catch (err) {
    return next(err)
  }
}

async function getBillByNumberHandler(req, res, next) {
  try {
    const { billNumber } = req.params
    if (!billNumber || !billNumber.trim()) {
      return badRequest(res, 'Bill number is required.')
    }
    const bill = await getBillByNumber(billNumber.trim())
    if (!bill) return notFound(res, `Bill not found: ${billNumber}`)
    return success(res, bill)
  } catch (err) {
    return next(err)
  }
}

async function createBillHandler(req, res, next) {
  try {
    const payload = req.body
    if (!payload || typeof payload !== 'object') {
      return badRequest(res, 'Request body is required.')
    }
    const bill = await createBill(payload)
    return created(res, bill)
  } catch (err) {
    // Surface billing-specific errors as 400/409 rather than 500.
    if (
      err.message &&
      (
        /invalid|required|must|at least/i.test(err.message) ||
        /insufficient stock|not found/i.test(err.message)
      )
    ) {
      return res.status(
        /insufficient stock|not found/i.test(err.message) ? 409 : 400
      ).json({ success: false, error: err.message })
    }
    return next(err)
  }
}

module.exports = {
  listBills,
  getLastBillHandler,
  getBillByNumberHandler,
  createBillHandler,
}
