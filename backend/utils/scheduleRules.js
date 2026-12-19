// Venue, session and qualification rules for Task 3 (P20). Pure functions only.

const SESSION_EARLIEST = '09:00'
const SESSION_LATEST = '18:00'

function sessionMinutes(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

// Sessions begin and end on the hour or half hour between 09:00 and 18:00
// Pakistan time and must have positive duration.
function validateSession(start, end) {
  const startMinutes = sessionMinutes(start)
  const endMinutes = sessionMinutes(end)
  if (startMinutes === null || endMinutes === null) {
    return 'Session times must use HH:MM format.'
  }
  if (startMinutes % 30 !== 0 || endMinutes % 30 !== 0) {
    return 'Sessions must begin and end on the hour or half hour.'
  }
  if (start < SESSION_EARLIEST || end > SESSION_LATEST || start > SESSION_LATEST) {
    return 'Sessions must run between 09:00 and 18:00 Pakistan time.'
  }
  if (endMinutes <= startMinutes) {
    return 'A session must have positive duration.'
  }
  return ''
}

// Back-to-back sessions are permitted: overlap is half-open.
function sessionsOverlap(a, b) {
  if (!a || !b || a.day !== b.day) return false
  return sessionMinutes(a.start) < sessionMinutes(b.end)
    && sessionMinutes(b.start) < sessionMinutes(a.end)
}

// A workshop needs one seat for each advertised place. A competition needs
// 5 seats for every team it can admit, regardless of current enrollment.
function seatsRequired(event) {
  return event.format === 'Competition' ? event.capacity * 5 : event.capacity
}

// The three festival days beginning on the festival first date.
function festivalDays(firstDate) {
  const days = []
  for (let offset = 0; offset < 3; offset += 1) {
    const date = new Date(`${firstDate}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() + offset)
    days.push(date.toISOString().slice(0, 10))
  }
  return days
}

// A team qualifies only if its captain and at least 75% of the submitted
// roster are present, counting the captain once and rounding the required
// headcount up.
function qualification(rosterIds, captainId, presentIds) {
  const present = new Set(presentIds.map(String))
  const roster = rosterIds.map(String)
  const presentCount = roster.filter((memberId) => present.has(memberId)).length
  const required = Math.ceil(roster.length * 0.75)
  const captainPresent = present.has(String(captainId))
  const qualified = captainPresent && presentCount >= required
  let reason = ''
  if (!qualified) {
    const parts = []
    if (!captainPresent) parts.push('the captain was absent')
    if (presentCount < required) {
      parts.push(`only ${presentCount} of ${roster.length} roster members were present (${required} required)`)
    }
    reason = `Team did not qualify: ${parts.join(' and ')}.`
  }
  return { qualified, presentCount, required, captainPresent, reason }
}

module.exports = {
  SESSION_EARLIEST,
  SESSION_LATEST,
  sessionMinutes,
  validateSession,
  sessionsOverlap,
  seatsRequired,
  festivalDays,
  qualification,
}
