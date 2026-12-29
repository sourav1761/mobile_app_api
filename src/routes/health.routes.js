'use strict'

const express = require('express')
const { getStatus } = require('../config/database')

const router = express.Router()

// GET /api/health — excluded from API secret check (used by Render uptime monitor).
router.get('/', (_req, res) => {
  const db = getStatus()
  const status = db.connected ? 'ok' : 'degraded'
  return res.status(db.connected ? 200 : 503).json({
    success: db.connected,
    status,
    database: db.database,
    connected: db.connected,
    timestamp: new Date().toISOString(),
  })
})

module.exports = router
