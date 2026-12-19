const test = require('node:test')
const assert = require('node:assert/strict')
const {
  requestFingerprint,
  requestScope,
  auditResponse,
  sameRequest,
  idempotency,
} = require('../Middleware/idempotencyMiddleware')
const { buildAuditPayload } = require('../utils/task3Service')

test('idempotency fingerprints ignore object property order but include query/body values', () => {
  const first = requestFingerprint({ amount: 10, reference: 'abc' }, { view: 'full' })
  const reordered = requestFingerprint({ reference: 'abc', amount: 10 }, { view: 'full' })
  const changed = requestFingerprint({ amount: 11, reference: 'abc' }, { view: 'full' })
  assert.equal(first, reordered)
  assert.notEqual(first, changed)
  assert.equal(sameRequest({ requestFingerprint: first }, reordered), true)
  assert.equal(sameRequest({ requestFingerprint: changed }, reordered), false)
})

test('idempotency middleware bypasses safe methods and requests without a key', async () => {
  let called = false
  const next = () => { called = true }
  await idempotency({ method: 'GET', get: () => '' }, {}, next)
  await idempotency({ method: 'POST', get: () => '', user: { id: 'u1' } }, {}, next)
  assert.equal(called, true)
})

test('idempotency middleware rejects an oversized key before database access', async () => {
  let response
  const res = {
    status(code) { response = { status: code }; return this },
    json(payload) { response.payload = payload; return this },
  }
  await idempotency({
    method: 'POST',
    get: () => 'x'.repeat(201),
    user: { id: 'u1' },
  }, res, () => {})
  assert.equal(response.status, 400)
  assert.match(response.payload.message, /200 characters/)
})

test('idempotency scope isolates user, method, route and key', () => {
  const base = requestScope({ userId: 'u1', method: 'post', route: '/api/entries/1/payments', key: 'k1' })
  assert.equal(base, requestScope({ userId: 'u1', method: 'POST', route: '/api/entries/1/payments', key: 'k1' }))
  assert.notEqual(base, requestScope({ userId: 'u2', method: 'POST', route: '/api/entries/1/payments', key: 'k1' }))
  assert.notEqual(base, requestScope({ userId: 'u1', method: 'PUT', route: '/api/entries/1/payments', key: 'k1' }))
  assert.notEqual(base, requestScope({ userId: 'u1', method: 'POST', route: '/api/entries/2/payments', key: 'k1' }))
})

test('completed idempotency response stores status and payload', () => {
  const record = { status: 'pending', responseStatus: null, responsePayload: null, completedAt: null }
  const result = auditResponse(record, 201, { id: 'entry-1' })
  assert.equal(result, record)
  assert.equal(record.status, 'completed')
  assert.equal(record.responseStatus, 201)
  assert.deepEqual(record.responsePayload, { id: 'entry-1' })
  assert.ok(record.completedAt instanceof Date)
})

test('audit payload preserves actor, festival time and before/after values', () => {
  const at = new Date('2027-04-20T10:00:00.000Z')
  const payload = buildAuditPayload({
    category: 'attendance',
    action: 'attendance_member_decision',
    event: { _id: 'event-1', code: 'CMP100' },
    entryId: 'entry-1',
    actor: { id: 'user-1', name: 'Organizer' },
    now: at,
    before: { userId: 'member-1', present: null },
    after: { userId: 'member-1', present: true },
  })
  assert.deepEqual(payload, {
    category: 'attendance',
    action: 'attendance_member_decision',
    eventId: 'event-1',
    eventCode: 'CMP100',
    entryId: 'entry-1',
    actorId: 'user-1',
    actorName: 'Organizer',
    at,
    before: { userId: 'member-1', present: null },
    after: { userId: 'member-1', present: true },
  })
})
