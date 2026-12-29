'use strict'

/**
 * errorHandler.js
 *
 * Global Express error handler.
 * Catches errors thrown or passed to next(err) anywhere in the pipeline.
 *
 * Rules:
 * - Never expose MongoDB connection strings, stack traces or internal field
 *   names in the response body.
 * - Log the full error server-side so it's visible in Render logs.
 * - Return a clean JSON error body to the client.
 */

function errorHandler(err, req, res, _next) {
  // Always log the full error on the server.
  console.error(`[ERROR] ${req.method} ${req.path}:`, err)

  // Map known error patterns to appropriate HTTP status codes.
  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, error: err.message })
  }

  if (err.message && /not found/i.test(err.message)) {
    return res.status(404).json({ success: false, error: err.message })
  }

  if (err.message && /not connected|database is not/i.test(err.message)) {
    return res.status(503).json({ success: false, error: 'Database is temporarily unavailable.' })
  }

  if (err.message && /insufficient stock|product not found/i.test(err.message)) {
    return res.status(409).json({ success: false, error: err.message })
  }

  // Generic 500 — do not leak internal details to the client.
  return res.status(500).json({ success: false, error: 'An unexpected error occurred.' })
}

module.exports = errorHandler
