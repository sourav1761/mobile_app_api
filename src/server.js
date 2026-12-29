'use strict'

/**
 * server.js — entry point
 *
 * Starts an Express HTTP server that provides the mobile API for the
 * Commercial Billing System.  This server connects to the SAME MongoDB Atlas
 * database as the Windows Electron application and is fully independent of
 * that application's codebase.
 *
 * Environment variables (see .env.example):
 *   MONGODB_URI   — full Atlas connection string
 *   DB_NAME       — database name (default: commercial_billing)
 *   PORT          — port to listen on (default: 5000; Render sets this)
 *   API_SECRET    — shared secret sent in X-Api-Secret header
 *   ALLOWED_ORIGINS — comma-separated CORS origins (blank = allow all)
 */

require('dotenv').config()

const express = require('express')
const helmet = require('helmet')
const cors = require('cors')
const rateLimit = require('express-rate-limit')

const { connect, disconnect } = require('./config/database')
const apiSecurity = require('./middleware/apiSecurity')
const errorHandler = require('./middleware/errorHandler')

const healthRoutes = require('./routes/health.routes')
const productRoutes = require('./routes/products.routes')
const billRoutes = require('./routes/bills.routes')
const stockRoutes = require('./routes/stock.routes')

const app = express()

// ─── Security headers ─────────────────────────────────────────────────────────
app.use(helmet())

// ─── CORS ─────────────────────────────────────────────────────────────────────
const rawOrigins = process.env.ALLOWED_ORIGINS || ''
const allowedOrigins = rawOrigins
  .split(',')
  .map(o => o.trim())
  .filter(Boolean)

app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'X-Api-Secret'],
}))

// ─── Rate limiting ────────────────────────────────────────────────────────────
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500,                  // generous limit for a private family app
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later.' },
})
app.use(limiter)

// ─── Body parsing ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }))

// ─── API secret check ─────────────────────────────────────────────────────────
app.use(apiSecurity)

// ─── Root route ───────────────────────────────────────────────────────────────
app.get('/', (_req, res) => {
  res.json({
    service: 'Commercial Billing Mobile API',
    version: '1.0.0',
    health: '/api/health',
  })
})

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/health', healthRoutes)
app.use('/api/products', productRoutes)
app.use('/api/bills', billRoutes)
app.use('/api/stock', stockRoutes)

// ─── 404 handler ──────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, error: `Route not found: ${req.method} ${req.path}` })
})

// ─── Global error handler ─────────────────────────────────────────────────────
app.use(errorHandler)

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '5000', 10)

async function start() {
  try {
    console.log('[SERVER] Connecting to MongoDB…')
    await connect()

    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`[SERVER] Mobile API running on port ${PORT}`)
      console.log(`[SERVER] Health: http://localhost:${PORT}/api/health`)
    })

    // ── Graceful shutdown ────────────────────────────────────────────────────
    const shutdown = async (signal) => {
      console.log(`[SERVER] ${signal} received — shutting down…`)
      server.close(async () => {
        await disconnect()
        console.log('[SERVER] Shutdown complete.')
        process.exit(0)
      })
    }

    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
  } catch (err) {
    console.error('[SERVER] Failed to start:', err.message)
    process.exit(1)
  }
}

start()
