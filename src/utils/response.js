'use strict'

/**
 * Uniform JSON response helpers.
 * Every successful response: { success: true, data: <payload> }
 * Every error response:      { success: false, error: <message> }
 */

function success(res, data, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data })
}

function created(res, data) {
  return success(res, data, 201)
}

function notFound(res, message = 'Not found') {
  return res.status(404).json({ success: false, error: message })
}

function badRequest(res, message = 'Bad request') {
  return res.status(400).json({ success: false, error: message })
}

function serverError(res, message = 'Internal server error') {
  return res.status(500).json({ success: false, error: message })
}

function unauthorized(res, message = 'Unauthorized') {
  return res.status(401).json({ success: false, error: message })
}

module.exports = { success, created, notFound, badRequest, serverError, unauthorized }
