import { ApprovalError, MAX_BODY_BYTES, SCHEMA_VERSION } from './store.js'

export const API_PREFIX = '/approval-center/api'

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(body)
}

function errorStatus(error) {
  if (error.code === 'database_busy') return 503
  if (error.code === 'not_found') return 404
  if (error.code === 'comment_required') return 422
  if (error.code === 'too_large') return 413
  if (['stale', 'stale_payload', 'already_decided', 'batch_closed'].includes(error.code)) return 409
  if (error.code === 'invalid') return 400
  return 500
}

function sendError(res, error) {
  if (error instanceof ApprovalError) {
    sendJson(res, errorStatus(error), {
      ok: false,
      code: error.code,
      message: error.message,
      ...error.details,
    })
    return
  }
  console.error('approval-center: request failed', error)
  sendJson(res, 500, { ok: false, code: 'internal', message: 'internal server error' })
}

async function readJson(req) {
  const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') throw new ApprovalError('invalid', 'content-type must be application/json')
  const declared = Number(req.headers['content-length'] || 0)
  if (declared > MAX_BODY_BYTES) throw new ApprovalError('too_large', `request body exceeds ${MAX_BODY_BYTES} bytes`)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new ApprovalError('too_large', `request body exceeds ${MAX_BODY_BYTES} bytes`)
    chunks.push(chunk)
  }
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApprovalError('invalid', 'request body must be valid JSON')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ApprovalError('invalid', 'request body must be a JSON object')
  return value
}

function methodNotAllowed(res, allowed) {
  res.setHeader('allow', allowed)
  sendJson(res, 405, { ok: false, code: 'method_not_allowed', message: `use ${allowed}` })
}

export function createApprovalHttpHandler(store) {
  return async function approvalHttpHandler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://approval-center.invalid')
      if (url.pathname === `${API_PREFIX}/health`) {
        if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
        return sendJson(res, 200, { ok: true, schemaVersion: SCHEMA_VERSION })
      }
      if (url.pathname === `${API_PREFIX}/snapshot`) {
        if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
        const batchId = url.searchParams.get('batchId')
        if (batchId) return sendJson(res, 200, { ok: true, batch: store.getBatch(batchId) })
        const rawLimit = url.searchParams.get('limit')
        const limit = rawLimit === null ? 50 : Number(rawLimit)
        return sendJson(res, 200, { ok: true, batches: store.listBatches(limit) })
      }
      if (url.pathname === `${API_PREFIX}/decide`) {
        if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
        const input = await readJson(req)
        return sendJson(res, 200, store.decide(input, { kind: 'user', via: 'web' }))
      }
      return sendJson(res, 404, { ok: false, code: 'not_found', message: 'unknown Approval Center endpoint' })
    } catch (error) {
      return sendError(res, error)
    }
  }
}
