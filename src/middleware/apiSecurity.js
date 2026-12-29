'use strict'

/**
 * apiSecurity.js
 *
 * Validates that every request carries the shared API secret in the
 * X-API-Secret header (or x-api-secret — headers are case-insensitive in HTTP
 * and Express normalises them to lower-case).
 *
 * The secret is set in the .env file and in Render's environment variables.
 * The Android application must send this header with every request.
 * The header value is compared with a timing-safe equality check to prevent
 * timing-side-channel attacks.
 *
 * Health check is excluded so Render's uptime monitor doesn't require a secret.
 */

const crypto = require('crypto')
const { unauthorized } = require('../utils/response')

const EXCLUDED_PATHS = ['/api/health', '/']

function apiSecurity(req, res, next) {
  if (EXCLUDED_PATHS.includes(req.path)) {
    return next()
  }

  const secret = process.env.API_SECRET
  if (!secret) {
    // If no secret is configured, block all requests.
    return unauthorized(res, 'API security is not configured on the server.')
  }

  const provided = req.headers['x-api-secret'] || ''

  // Constant-time comparison prevents timing attacks.
  let valid = false
  try {
    const a = Buffer.from(provided)
    const b = Buffer.from(secret)
    if (a.length === b.length) {
      valid = crypto.timingSafeEqual(a, b)
    }
  } catch {
    valid = false
  }

  if (!valid) {
    return unauthorized(res, 'Invalid or missing API secret.')
  }

  return next()
}

module.exports = apiSecurity
