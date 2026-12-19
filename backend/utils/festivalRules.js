const EVENT_FORMATS = ['Workshop', 'Competition']
const USER_ROLES = ['Participant', 'Organizer', 'Admin', 'Judge']
const DIVISIONS = ['A', 'B', 'C']
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

function validDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const check = new Date(Date.UTC(year, month - 1, day))
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
}

function validDateTime(value) {
  if (typeof value !== 'string') return false
  const match = value.match(DATE_TIME_PATTERN)
  if (!match || !validDate(`${match[1]}-${match[2]}-${match[3]}`)) return false
  const hour = Number(match[4])
  const minute = Number(match[5])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

function eventState(event, clock) {
  if (event.cancelledAt) return 'Cancelled'
  if (!event.published) return 'Draft'
  if (clock < event.opening) return 'Upcoming'
  if (clock < event.closing) return 'Open'
  return 'Closed'
}

function validateEvent(event, festival, existingEvents, editingId = null) {
  if (!/^[A-Z0-9]+$/.test(event.code)) return 'Event code must contain only uppercase English letters and digits.'
  if (existingEvents.some((item) => item.code === event.code && String(item._id) !== String(editingId))) {
    return `Event code ${event.code} is already in use.`
  }
  if (typeof event.title !== 'string' || !event.title.trim()) return 'Title is required.'
  if (typeof event.description !== 'string' || !event.description.trim()) return 'Description is required.'
  if (!EVENT_FORMATS.includes(event.format)) return 'Format must be Workshop or Competition.'
  if (!Number.isInteger(Number(event.capacity)) || Number(event.capacity) < 1 || Number(event.capacity) > 22) {
    return 'Capacity must be a whole number from 1 to 22.'
  }
  if (!Number.isInteger(Number(event.fee)) || Number(event.fee) < 0 || Number(event.fee) > 5500) {
    return 'Entry fee must be a whole number from PKR 0 to PKR 5,500.'
  }
  if (!validDateTime(event.opening) || !validDateTime(event.closing) || event.opening >= event.closing) {
    return 'Opening must be a valid Pakistan time earlier than closing.'
  }
  if (event.closing >= `${festival.firstDate}T00:00`) {
    return 'Closing must be strictly before 00:00 on the first festival date.'
  }
  if (Number(event.capacity) < Number(event.registeredCount || 0)) {
    return 'Capacity cannot be lower than the current number of registrations.'
  }
  if (event.published && event.format === 'Workshop') {
    const sameFee = existingEvents.filter((item) =>
      String(item._id) !== String(editingId) && item.published &&
      item.format === 'Workshop' && Number(item.fee) === Number(event.fee)
    )
    const windows = [...sameFee, event]
    const openingTimes = [...new Set(windows.map((item) => item.opening))].sort()
    for (const instant of openingTimes) {
      const activeCount = windows.filter((item) => item.opening <= instant && instant < item.closing).length
      if (activeCount > 2) {
        return `At most two published workshops with the same fee may overlap. The ${event.code} change was rejected.`
      }
    }
  }
  return ''
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

module.exports = { EVENT_FORMATS, USER_ROLES, DIVISIONS, validDate, validDateTime, eventState, validateEvent, normalizeEmail, validEmail }
