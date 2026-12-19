const crypto = require('node:crypto')
const IdempotencyRecord = require('../Models/IdempotencyRecord')

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = canonicalize(value[key])
      return result
    }, {})
  }
  return value
}

function requestFingerprint(body, query) {
  return crypto.createHash('sha256')
    .update(JSON.stringify(canonicalize({ body: body || {}, query: query || {} })))
    .digest('hex')
}

function requestRoute(req) {
  return req.route && req.route.path
    ? `${req.baseUrl || ''}${req.route.path}`
    : `${req.baseUrl || ''}${req.path}`
}

function requestScope({ userId, method, route, key }) {
  return `${String(userId)}:${String(method).toUpperCase()}:${route}:${key}`
}

function auditResponse(record, status, payload) {
  record.status = 'completed'
  record.responseStatus = status
  record.responsePayload = payload === undefined ? null : payload
  record.completedAt = new Date()
  return record
}

function sameRequest(record, fingerprint) {
  return record && record.requestFingerprint === fingerprint
}

async function idempotency(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next()
  const key = String(req.get('Idempotency-Key') || '').trim()
  if (!key) return next()
  if (!req.user || !req.user.id) return res.status(401).json({ message: 'A valid sign-in token is required.' })
  if (key.length > 200) return res.status(400).json({ message: 'Idempotency-Key must be 200 characters or fewer.' })

  const route = requestRoute(req)
  const fingerprint = requestFingerprint(req.body, req.query)
  const scope = requestScope({ userId: req.user.id, method: req.method, route, key })
  let record = await IdempotencyRecord.findOne({ scope })
  if (record) {
    if (!sameRequest(record, fingerprint)) {
      return res.status(409).json({ message: 'This Idempotency-Key was already used for a different request.' })
    }
    if (record.status === 'pending') {
      return res.status(409).json({ message: 'This request is still being processed; retry with the same Idempotency-Key.' })
    }
    res.set('Idempotency-Replayed', 'true')
    return res.status(record.responseStatus).json(record.responsePayload)
  }

  try {
    record = await IdempotencyRecord.create({
      key,
      userId: req.user.id,
      method: req.method,
      route,
      scope,
      requestFingerprint: fingerprint,
    })
  } catch (error) {
    if (error.code !== 11000) return next(error)
    record = await IdempotencyRecord.findOne({ scope })
    if (!record) return next(error)
    if (!sameRequest(record, fingerprint)) {
      return res.status(409).json({ message: 'This Idempotency-Key was already used for a different request.' })
    }
    if (record.status === 'pending') {
      return res.status(409).json({ message: 'This request is still being processed; retry with the same Idempotency-Key.' })
    }
    res.set('Idempotency-Replayed', 'true')
    return res.status(record.responseStatus).json(record.responsePayload)
  }

  let completed = false
  const complete = (status, payload) => {
    if (completed) return Promise.resolve()
    completed = true
    return auditResponse(record, status, payload).save()
  }
  const originalJson = res.json.bind(res)
  const originalSend = res.send.bind(res)
  res.json = (payload) => {
    complete(res.statusCode, payload).then(() => originalJson(payload)).catch(next)
    return res
  }
  res.send = (payload) => {
    complete(res.statusCode, payload).then(() => originalSend(payload)).catch(next)
    return res
  }
  return next()
}

module.exports = {
  canonicalize,
  requestFingerprint,
  requestRoute,
  requestScope,
  auditResponse,
  sameRequest,
  idempotency,
}
