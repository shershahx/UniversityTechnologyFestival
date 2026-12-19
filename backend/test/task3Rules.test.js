const test = require('node:test')
const assert = require('node:assert/strict')
const { invoiceAmounts, refundEntitlement, roundHalfUp } = require('../utils/financeRules')
const {
  validateSession,
  sessionsOverlap,
  seatsRequired,
  festivalDays,
  qualification,
} = require('../utils/scheduleRules')
const { criterionAverages, rankTeams, round2HalfUp } = require('../utils/resultsRules')
const { planSettlement } = require('../utils/entryRules')

const OPENING = '2027-04-14T09:00'
const CLOSING = '2027-04-16T09:00' // midpoint 2027-04-15T09:00 PKT

test('discount applies only when confirmation is strictly before the midpoint', () => {
  const before = invoiceAmounts(2000, '2027-04-15T08:59:00+05:00', OPENING, CLOSING)
  assert.deepEqual(before, { originalFee: 2000, discount: 500, charge: 1500, discounted: true })
  const atMidpoint = invoiceAmounts(2000, '2027-04-15T09:00:00+05:00', OPENING, CLOSING)
  assert.equal(atMidpoint.charge, 2000)
  assert.equal(atMidpoint.discount, 0)
  const after = invoiceAmounts(2000, '2027-04-16T08:00:00+05:00', OPENING, CLOSING)
  assert.equal(after.charge, 2000)
})

test('charge rounds to nearest rupee, halves up', () => {
  // 1050 * 0.75 = 787.5 -> 788
  assert.equal(invoiceAmounts(1050, '2027-04-14T10:00:00+05:00', OPENING, CLOSING).charge, 788)
  assert.equal(roundHalfUp(2.5), 3)
  assert.equal(roundHalfUp(2.4), 2)
  assert.equal(invoiceAmounts(0, '2027-04-14T10:00:00+05:00', OPENING, CLOSING).charge, 0)
})

test('refund entitlement by withdrawal kind', () => {
  assert.equal(refundEntitlement('voluntary', 1000), 600)
  assert.equal(refundEntitlement('voluntary', 788), 473) // 472.8 -> 473
  assert.equal(refundEntitlement('voluntary', 775), 465)
  assert.equal(refundEntitlement('organizer', 788), 788)
  assert.equal(refundEntitlement('cancellation', 788), 788)
  assert.equal(refundEntitlement('voluntary', 0), 0)
})

test('session validation: half hours, 09:00-18:00, positive duration', () => {
  assert.equal(validateSession('09:00', '10:30'), '')
  assert.equal(validateSession('17:30', '18:00'), '')
  assert.match(validateSession('09:15', '10:00'), /half hour/)
  assert.match(validateSession('08:30', '10:00'), /09:00 and 18:00/)
  assert.match(validateSession('17:00', '18:30'), /09:00 and 18:00/)
  assert.match(validateSession('10:00', '10:00'), /positive duration/)
  assert.match(validateSession('11:00', '10:00'), /positive duration/)
})

test('back-to-back sessions do not overlap', () => {
  const a = { day: '2027-04-20', start: '09:00', end: '10:30' }
  const b = { day: '2027-04-20', start: '10:30', end: '12:00' }
  const c = { day: '2027-04-20', start: '10:00', end: '11:00' }
  const d = { day: '2027-04-21', start: '09:30', end: '10:00' }
  assert.equal(sessionsOverlap(a, b), false)
  assert.equal(sessionsOverlap(a, c), true)
  assert.equal(sessionsOverlap(a, d), false)
})

test('seat requirements by format', () => {
  assert.equal(seatsRequired({ format: 'Workshop', capacity: 18 }), 18)
  assert.equal(seatsRequired({ format: 'Competition', capacity: 20 }), 100)
})

test('festival days span three days from first date', () => {
  assert.deepEqual(festivalDays('2027-04-20'), ['2027-04-20', '2027-04-21', '2027-04-22'])
  assert.deepEqual(festivalDays('2027-04-30'), ['2027-04-30', '2027-05-01', '2027-05-02'])
})

test('qualification needs captain present and 75% rounded up', () => {
  // Roster 3: required 3. Roster 4: required 3. Roster 5: required 4.
  assert.equal(qualification(['c', 'a', 'b'], 'c', ['c', 'a', 'b']).qualified, true)
  assert.equal(qualification(['c', 'a', 'b'], 'c', ['c', 'a']).qualified, false)
  assert.equal(qualification(['c', 'a', 'b', 'd'], 'c', ['c', 'a', 'b']).qualified, true)
  assert.equal(qualification(['c', 'a', 'b', 'd'], 'c', ['a', 'b', 'd']).qualified, false)
  assert.equal(qualification(['c', 'a', 'b', 'd', 'e'], 'c', ['c', 'a', 'b', 'd']).qualified, true)
  assert.match(qualification(['c', 'a', 'b'], 'c', ['a', 'b']).reason, /captain was absent/)
})

test('criterion averages and certified override', () => {
  const submissions = [
    { scores: { design: 80, execution: 90, impact: 70 } },
    { scores: { design: 82, execution: 91, impact: 71 } },
    { scores: { design: 84, execution: 92, impact: 72 } },
  ]
  assert.deepEqual(criterionAverages(submissions), { design: 82, execution: 91, impact: 71 })
  assert.equal(criterionAverages(submissions, { design: 95 }).design, 95)
})

test('ranking weights, tie-breaks and display rounding', () => {
  const teams = [
    { entryId: 't1', teamName: 'One', captainId: 'c1', memberIds: [], sequence: 5, averages: { design: 80, execution: 80, impact: 80 } },
    { entryId: 't2', teamName: 'Two', captainId: 'c2', memberIds: [], sequence: 3, averages: { design: 80, execution: 80, impact: 80 } },
    { entryId: 't3', teamName: 'Three', captainId: 'c3', memberIds: [], sequence: 1, averages: { design: 100, execution: 60, impact: 100 } },
  ]
  // t3 total = 20 + 27 + 35 = 82; t1/t2 total 80, execution equal, earlier sequence wins.
  const ranked = rankTeams(teams)
  assert.deepEqual(ranked.map((team) => [team.entryId, team.rank, team.total]),
    [['t3', 1, 82], ['t2', 2, 80], ['t1', 3, 80]])
  assert.equal(round2HalfUp(80.125), 80.13)
  assert.equal(round2HalfUp(80.124), 80.12)
})

test('settlement skips claims with a schedule conflict, keeps their place', () => {
  const clock = '2027-04-14T10:00'
  const scheduled = {
    id: 'e1', code: 'AAA100', format: 'Workshop', capacity: 1, fee: 100,
    opening: '2027-04-14T09:00', closing: '2027-04-16T09:00', published: true,
    allocation: { day: '2027-04-20', start: '09:00', end: '11:00' },
  }
  const other = {
    id: 'e2', code: 'BBB200', format: 'Workshop', capacity: 5, fee: 100,
    opening: '2027-04-14T09:00', closing: '2027-04-16T09:00', published: true,
    allocation: { day: '2027-04-20', start: '10:00', end: '12:00' },
  }
  const entries = [
    { id: 'x1', eventId: 'e2', division: 'B', memberIds: ['busy'], status: 'confirmed', sequence: 1 },
    { id: 'x2', eventId: 'e1', division: 'A', memberIds: ['busy'], status: 'waiting', sequence: 2 },
    { id: 'x3', eventId: 'e1', division: 'B', memberIds: ['free'], status: 'waiting', sequence: 3 },
  ]
  const promotions = planSettlement([scheduled, other], entries, clock)
  assert.deepEqual(promotions.map((entry) => entry.id), ['x3'])
})

test('settlement never admits anyone to a cancelled event', () => {
  const clock = '2027-04-14T10:00'
  const cancelled = {
    id: 'e1', code: 'AAA100', format: 'Workshop', capacity: 2, fee: 100,
    opening: '2027-04-14T09:00', closing: '2027-04-16T09:00', published: true,
    cancelledAt: new Date(),
  }
  const entries = [
    { id: 'x1', eventId: 'e1', division: 'A', memberIds: ['u1'], status: 'waiting', sequence: 1 },
  ]
  assert.deepEqual(planSettlement([cancelled], entries, clock), [])
})
