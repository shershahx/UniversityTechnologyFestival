const test = require('node:test')
const assert = require('node:assert/strict')
const {
  eventState,
  normalizeEmail,
  validDate,
  validDateTime,
  validateEvent,
} = require('../utils/festivalRules')

const festival = { firstDate: '2027-04-20' }

function event(overrides = {}) {
  return {
    code: 'WSHOP1',
    title: 'A useful workshop',
    description: 'A detailed event description.',
    format: 'Workshop',
    capacity: 12,
    fee: 2500,
    opening: '2027-04-12T10:00',
    closing: '2027-04-12T12:00',
    published: false,
    registeredCount: 0,
    ...overrides,
  }
}

test('validates real festival calendar dates and minute-precision Pakistan times', () => {
  assert.equal(validDate('2027-04-20'), true)
  assert.equal(validDate('2027-02-29'), false)
  assert.equal(validDateTime('2027-04-12T23:59'), true)
  assert.equal(validDateTime('2027-04-12T24:00'), false)
  assert.equal(validDateTime('2027-04-12T09:30:15'), false)
})

test('derives published event states at exact opening and closing boundaries', () => {
  const published = event({ published: true, opening: '2027-04-12T10:00', closing: '2027-04-12T12:00' })
  assert.equal(eventState(published, '2027-04-12T09:59'), 'Upcoming')
  assert.equal(eventState(published, '2027-04-12T10:00'), 'Open')
  assert.equal(eventState(published, '2027-04-12T11:59'), 'Open')
  assert.equal(eventState(published, '2027-04-12T12:00'), 'Closed')
  assert.equal(eventState({ ...published, published: false }, '2027-04-12T10:30'), 'Draft')
})

test('requires an uppercase alphanumeric code and valid whole-number limits', () => {
  assert.match(validateEvent(event({ code: 'lowercase' }), festival, []), /uppercase English letters and digits/)
  assert.match(validateEvent(event({ capacity: 23 }), festival, []), /Capacity/)
  assert.match(validateEvent(event({ capacity: 1.5 }), festival, []), /Capacity/)
  assert.match(validateEvent(event({ fee: 5501 }), festival, []), /Entry fee/)
  assert.match(validateEvent(event({ fee: 12.5 }), festival, []), /Entry fee/)
})

test('requires opening before closing and closing strictly before first-date midnight', () => {
  assert.match(validateEvent(event({ opening: '2027-04-12T12:00', closing: '2027-04-12T12:00' }), festival, []), /Opening must/)
  assert.match(validateEvent(event({ closing: '2027-04-20T00:00' }), festival, []), /strictly before 00:00/)
  assert.equal(validateEvent(event({ opening: '2027-04-19T22:00', closing: '2027-04-19T23:59' }), festival, []), '')
})

test('rejects a published third overlapping workshop at the same fee', () => {
  const existing = [
    event({ _id: 'one', code: 'WSHOP1', published: true, opening: '2027-04-12T10:00', closing: '2027-04-12T13:00' }),
    event({ _id: 'two', code: 'WSHOP2', published: true, opening: '2027-04-12T11:00', closing: '2027-04-12T14:00' }),
  ]
  const candidate = event({ code: 'WSHOP3', published: true, opening: '2027-04-12T12:00', closing: '2027-04-12T15:00' })
  assert.match(validateEvent(candidate, festival, existing), /At most two published workshops/)
})

test('permits windows that meet at a closing instant and ignores exempt windows', () => {
  const existing = [event({ _id: 'one', published: true, opening: '2027-04-12T10:00', closing: '2027-04-12T12:00' })]
  const touching = event({ code: 'WSHOP2', published: true, opening: '2027-04-12T12:00', closing: '2027-04-12T14:00' })
  assert.equal(validateEvent(touching, festival, existing), '')

  const overlappingCompetition = event({ code: 'COMP1', format: 'Competition', published: true, opening: '2027-04-12T11:00', closing: '2027-04-12T13:00' })
  assert.equal(validateEvent(overlappingCompetition, festival, existing), '')

  const differentFee = event({ code: 'WSHOP2', fee: 1800, published: true, opening: '2027-04-12T11:00', closing: '2027-04-12T13:00' })
  assert.equal(validateEvent(differentFee, festival, existing), '')
})

test('does not count unpublished workshop windows and protects registered capacity', () => {
  const existing = [event({ _id: 'draft', published: false, opening: '2027-04-12T10:00', closing: '2027-04-12T13:00' })]
  const candidate = event({ code: 'WSHOP2', published: true, opening: '2027-04-12T11:00', closing: '2027-04-12T14:00' })
  assert.equal(validateEvent(candidate, festival, existing), '')
  assert.match(validateEvent(event({ capacity: 4, registeredCount: 5 }), festival, []), /current number of registrations/)
})

test('normalizes email addresses before uniqueness checks', () => {
  assert.equal(normalizeEmail('  PERSON@Example.edu  '), 'person@example.edu')
})
