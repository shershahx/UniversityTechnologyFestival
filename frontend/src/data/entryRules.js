// Entry, allowance and waiting-list rules for Task 2 (P20), mirroring
// backend/utils/entryRules.js for the local mock service.

export const MAX_CONFIRMED_ENTRIES = 4
export const TEAM_MIN_MEMBERS = 3
export const TEAM_MAX_MEMBERS = 5

// Within each event, division A ranks ahead of division C, followed by B.
export const DIVISION_RANK = { A: 0, C: 1, B: 2 }

export function divisionRank(division) {
  return Object.hasOwn(DIVISION_RANK, division) ? DIVISION_RANK[division] : 3
}

export function compareClaims(a, b) {
  return divisionRank(a.division) - divisionRank(b.division) || a.sequence - b.sequence
}

export function sortClaims(entries) {
  return [...entries].sort(compareClaims)
}

export function confirmedCounts(entries) {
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

export function confirmedCountFor(counts, userId) {
  return counts.get(String(userId)) || 0
}

export function blockingMemberIds(entry, counts) {
  return entry.memberIds
    .map(String)
    .filter((memberId) => confirmedCountFor(counts, memberId) >= MAX_CONFIRMED_ENTRIES)
}

export function isEligible(entry, counts) {
  return blockingMemberIds(entry, counts).length === 0
}

export function eventStats(event, entries) {
  let occupancy = 0
  let queueSize = 0
  for (const entry of entries) {
    if (String(entry.eventId) !== String(event.id)) continue
    if (entry.status === 'confirmed') occupancy += 1
    if (entry.status === 'waiting') queueSize += 1
  }
  return { occupancy, vacancies: Math.max(0, event.capacity - occupancy), queueSize }
}

export function compareSettlementEvents(a, b) {
  if (a.fee !== b.fee) return a.fee - b.fee
  if (a.code < b.code) return -1
  if (a.code > b.code) return 1
  return 0
}

export function planSettlement(events, entries, clock) {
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
    .filter((event) => event.published && event.opening <= clock && clock < event.closing)
    .sort(compareSettlementEvents)

  const promotions = []
  for (const event of openEvents) {
    const eventId = String(event.id)
    let occupancy = occupancyByEvent.get(eventId) || 0
    const queue = sortClaims(waitingByEvent.get(eventId) || [])
    while (occupancy < event.capacity) {
      const next = queue.find((entry) => isEligible(entry, counts))
      if (!next) break
      queue.splice(queue.indexOf(next), 1)
      promotions.push(next)
      occupancy += 1
      for (const memberId of next.memberIds) {
        const key = String(memberId)
        counts.set(key, (counts.get(key) || 0) + 1)
      }
    }
  }
  return promotions
}
