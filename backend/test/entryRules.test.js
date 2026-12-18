const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MAX_CONFIRMED_ENTRIES,
  compareClaims,
  confirmedCounts,
  blockingMemberIds,
  eventStats,
  planSettlement,
} = require('../utils/entryRules')

const CLOCK = '2027-04-14T10:00'

function event(overrides = {}) {
  return {
    id: 'e1',
    code: 'AAA100',
    format: 'Workshop',
    capacity: 2,
    fee: 1000,
    opening: '2027-04-14T09:00',
    closing: '2027-04-15T09:00',
    published: true,
    ...overrides,
  }
}

let sequence = 0
function entry(overrides = {}) {
  sequence += 1
  return {
    id: `entry-${sequence}`,
    eventId: 'e1',
    eventCode: 'AAA100',
    division: 'B',
    memberIds: [`user-${sequence}`],
    status: 'waiting',
    sequence,
    ...overrides,
  }
}

function confirmedEntriesFor(userId, count, eventId = 'elsewhere') {
  return Array.from({ length: count }, () => entry({
    eventId,
    memberIds: [userId],
    status: 'confirmed',
  }))
}

test('waiting priority is division A ahead of C ahead of B, then submission order', () => {
  const claims = [
    entry({ division: 'B', sequence: 1 }),
    entry({ division: 'C', sequence: 2 }),
    entry({ division: 'A', sequence: 3 }),
    entry({ division: 'A', sequence: 4 }),
    entry({ division: 'C', sequence: 5 }),
  ]
  const ordered = [...claims].sort(compareClaims).map((item) => item.sequence)
  assert.deepEqual(ordered, [3, 4, 2, 5, 1])
})

test('confirmed counts include every team member and ignore other statuses', () => {
  const entries = [
    entry({ status: 'confirmed', memberIds: ['a', 'b', 'c'] }),
    entry({ status: 'confirmed', memberIds: ['a'] }),
    entry({ status: 'waiting', memberIds: ['a', 'b'] }),
    entry({ status: 'withdrawn', memberIds: ['b'] }),
    entry({ status: 'expired', memberIds: ['c'] }),
  ]
  const counts = confirmedCounts(entries)
  assert.equal(counts.get('a'), 2)
  assert.equal(counts.get('b'), 1)
  assert.equal(counts.get('c'), 1)
})

test('blocking members are those at the confirmed-entry limit', () => {
  const entries = [
    ...confirmedEntriesFor('full', MAX_CONFIRMED_ENTRIES),
    ...confirmedEntriesFor('nearly', MAX_CONFIRMED_ENTRIES - 1),
  ]
  const counts = confirmedCounts(entries)
  const claim = entry({ memberIds: ['nearly', 'full', 'free'] })
  assert.deepEqual(blockingMemberIds(claim, counts), ['full'])
})

test('event stats count occupancy, vacancies and queue size from entries', () => {
  const entries = [
    entry({ status: 'confirmed' }),
    entry({ status: 'waiting' }),
    entry({ status: 'waiting' }),
    entry({ status: 'withdrawn' }),
    entry({ eventId: 'other', status: 'confirmed' }),
  ]
  assert.deepEqual(eventStats(event(), entries), { occupancy: 1, vacancies: 1, queueSize: 2 })
})

test('settlement promotes the highest-priority eligible claim into a vacancy', () => {
  const waitingB = entry({ division: 'B' })
  const waitingA = entry({ division: 'A' })
  const entries = [entry({ status: 'confirmed' }), waitingB, waitingA]
  const promotions = planSettlement([event()], entries, CLOCK)
  assert.deepEqual(promotions.map((item) => item.id), [waitingA.id])
})

test('a blocked claim keeps its position while a later eligible claim is promoted', () => {
  const blocked = entry({ division: 'A', memberIds: ['full'] })
  const eligible = entry({ division: 'B', memberIds: ['free'] })
  const entries = [
    ...confirmedEntriesFor('full', MAX_CONFIRMED_ENTRIES),
    entry({ status: 'confirmed' }),
    blocked,
    eligible,
  ]
  const promotions = planSettlement([event()], entries, CLOCK)
  assert.deepEqual(promotions.map((item) => item.id), [eligible.id])
  assert.equal(blocked.status, 'waiting')
})

test('settlement across events follows lowest fee, then ascending event code', () => {
  const cheap = event({ id: 'cheap', code: 'ZZZ900', fee: 500, capacity: 1 })
  const pricey = event({ id: 'pricey', code: 'AAA100', fee: 1500, capacity: 1 })
  const sameFeeB = event({ id: 'same-b', code: 'BBB200', fee: 500, capacity: 1 })
  // One shared member with room for exactly one more confirmation, so the
  // settlement order decides which event's claim is promoted.
  const shared = 'shared'
  const entries = [
    ...confirmedEntriesFor(shared, MAX_CONFIRMED_ENTRIES - 1),
    entry({ eventId: 'pricey', memberIds: [shared, 'p1', 'p2'] }),
    entry({ eventId: 'same-b', memberIds: [shared, 's1', 's2'] }),
    entry({ eventId: 'cheap', memberIds: [shared, 'c1', 'c2'] }),
  ]
  const promotions = planSettlement([pricey, sameFeeB, cheap], entries, CLOCK)
  // ZZZ900 and BBB200 tie on fee; BBB200 wins on code, then shared is full.
  assert.deepEqual(promotions.map((item) => item.eventId), ['same-b'])
})

test('settlement fills every vacancy but never exceeds capacity', () => {
  const entries = [
    entry({ division: 'A' }),
    entry({ division: 'C' }),
    entry({ division: 'B' }),
  ]
  const promotions = planSettlement([event({ capacity: 2 })], entries, CLOCK)
  assert.equal(promotions.length, 2)
  assert.deepEqual(promotions.map((item) => item.division), ['A', 'C'])
})

test('settlement ignores draft, upcoming and closed events', () => {
  const draft = event({ id: 'draft', published: false })
  const upcoming = event({ id: 'upcoming', opening: '2027-04-14T11:00' })
  const closed = event({ id: 'closed', closing: '2027-04-14T10:00' })
  const entries = [
    entry({ eventId: 'draft' }),
    entry({ eventId: 'upcoming' }),
    entry({ eventId: 'closed' }),
  ]
  assert.deepEqual(planSettlement([draft, upcoming, closed], entries, CLOCK), [])
})

test('no vacancy is left while an eligible claim exists, even behind blocked claims', () => {
  const entries = [
    ...confirmedEntriesFor('full', MAX_CONFIRMED_ENTRIES),
    entry({ division: 'A', memberIds: ['full'] }),
    entry({ division: 'C', memberIds: ['also-full'] }),
    ...confirmedEntriesFor('also-full', MAX_CONFIRMED_ENTRIES),
    entry({ division: 'B', memberIds: ['free'] }),
  ]
  const promotions = planSettlement([event({ capacity: 1 })], entries, CLOCK)
  assert.deepEqual(promotions.map((item) => item.memberIds), [['free']])
})
