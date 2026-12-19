const { sessionsOverlap } = require('./scheduleRules')

// Pure entry, allowance and waiting-list rules for Task 2 (P20).
// No database access here: controllers load plain records, ask these
// functions for decisions, then persist the outcome inside a transaction.

const MAX_CONFIRMED_ENTRIES = 4
const TEAM_MIN_MEMBERS = 3
const TEAM_MAX_MEMBERS = 5

// Within each event, division A ranks ahead of division C, followed by B.
const DIVISION_RANK = { A: 0, C: 1, B: 2 }

function divisionRank(division) {
  return Object.hasOwn(DIVISION_RANK, division) ? DIVISION_RANK[division] : 3
}

// Waiting priority: division first, then earlier submission. The sequence is
// monotonic, so earlier requests win even when recorded in the same minute.
function compareClaims(a, b) {
  return divisionRank(a.division) - divisionRank(b.division) || a.sequence - b.sequence
}

function sortClaims(entries) {
  return [...entries].sort(compareClaims)
}

// Confirmed-entry count per participant, across the whole festival,
// including events whose registration has closed. A team confirmation
// counts toward every member's allowance.
function confirmedCounts(entries) {
  const counts = new Map()
  for (const entry of entries) {
    if (entry.status !== 'confirmed') continue
    for (const memberId of entry.memberIds) {
      const key = String(memberId)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  return counts
}

function confirmedCountFor(counts, userId) {
  return counts.get(String(userId)) || 0
}

// Members of an entry who have reached the confirmed-entry limit and so
// block its confirmation.
function blockingMemberIds(entry, counts) {
  return entry.memberIds
    .map(String)
    .filter((memberId) => confirmedCountFor(counts, memberId) >= MAX_CONFIRMED_ENTRIES)
}

function isEligible(entry, counts) {
  return blockingMemberIds(entry, counts).length === 0
}

// A conflict involving even one member prevents confirmation. Member
// sessions come from confirmed entries in scheduled events.
function hasScheduleConflict(entry, session, memberSessions) {
  if (!session) return false
  return entry.memberIds.some((memberId) => {
    const sessions = memberSessions.get(String(memberId)) || []
    return sessions.some((other) => String(other.eventId) !== String(entry.eventId)
      && sessionsOverlap(session, other))
  })
}

function memberSessionsFrom(events, entries) {
  const sessionByEvent = new Map()
  for (const event of events) {
    if (event.allocation) sessionByEvent.set(String(event.id), event.allocation)
  }
  const memberSessions = new Map()
  for (const entry of entries) {
    if (entry.status !== 'confirmed') continue
    const session = sessionByEvent.get(String(entry.eventId))
    if (!session) continue
    for (const memberId of entry.memberIds) {
      const key = String(memberId)
      if (!memberSessions.has(key)) memberSessions.set(key, [])
      memberSessions.get(key).push({ ...session, eventId: entry.eventId })
    }
  }
  return { sessionByEvent, memberSessions }
}

// Occupancy counts confirmed entries only; each entry occupies one place.
function eventStats(event, entries) {
  let occupancy = 0
  let queueSize = 0
  for (const entry of entries) {
    if (String(entry.eventId) !== String(event.id)) continue
    if (entry.status === 'confirmed') occupancy += 1
    if (entry.status === 'waiting') queueSize += 1
  }
  return { occupancy, vacancies: Math.max(0, event.capacity - occupancy), queueSize }
}

// Settlement order across open events with vacancies: lowest entry fee
// first; ties follow ascending event code, compared as text.
function compareSettlementEvents(a, b) {
  if (a.fee !== b.fee) return a.fee - b.fee
  if (a.code < b.code) return -1
  if (a.code > b.code) return 1
  return 0
}

// Plan promotions for every open event with vacancies, without displacing
// existing confirmations. Blocked entries keep their queue position and are
// skipped; later eligible entries may be promoted past them. Promoting an
// entry consumes allowance, so eligibility is re-checked after each one.
// Returns the waiting entries to promote, in the order they are settled.
function planSettlement(events, entries, clock) {
  const counts = confirmedCounts(entries)
  const waitingByEvent = new Map()
  const occupancyByEvent = new Map()
  for (const entry of entries) {
    const eventId = String(entry.eventId)
    if (entry.status === 'confirmed') {
      occupancyByEvent.set(eventId, (occupancyByEvent.get(eventId) || 0) + 1)
    } else if (entry.status === 'waiting') {
      if (!waitingByEvent.has(eventId)) waitingByEvent.set(eventId, [])
      waitingByEvent.get(eventId).push(entry)
    }
  }

  const openEvents = events
    .filter((event) => event.published && !event.cancelledAt
      && event.opening <= clock && clock < event.closing)
    .sort(compareSettlementEvents)

  const { sessionByEvent, memberSessions } = memberSessionsFrom(events, entries)
  const promotions = []
  for (const event of openEvents) {
    const eventId = String(event.id)
    let occupancy = occupancyByEvent.get(eventId) || 0
    const queue = sortClaims(waitingByEvent.get(eventId) || [])
    const session = sessionByEvent.get(eventId) || null
    while (occupancy < event.capacity) {
      const next = queue.find((entry) => isEligible(entry, counts)
        && !hasScheduleConflict(entry, session, memberSessions))
      if (!next) break
      queue.splice(queue.indexOf(next), 1)
      promotions.push(next)
      occupancy += 1
      for (const memberId of next.memberIds) {
        const key = String(memberId)
        counts.set(key, (counts.get(key) || 0) + 1)
        if (session) {
          if (!memberSessions.has(key)) memberSessions.set(key, [])
          memberSessions.get(key).push({ ...session, eventId })
        }
      }
    }
  }
  return promotions
}

module.exports = {
  MAX_CONFIRMED_ENTRIES,
  TEAM_MIN_MEMBERS,
  TEAM_MAX_MEMBERS,
  DIVISION_RANK,
  divisionRank,
  compareClaims,
  sortClaims,
  confirmedCounts,
  confirmedCountFor,
  blockingMemberIds,
  isEligible,
  hasScheduleConflict,
  memberSessionsFrom,
  eventStats,
  compareSettlementEvents,
  planSettlement,
}
