export const EVENT_STATES = ['Open', 'Closed', 'Upcoming', 'Cancelled']

export function eventState(event, clock) {
  if (event.cancelledAt) return 'Cancelled'
  if (!event.published) return 'Draft'
  if (clock < event.opening) return 'Upcoming'
  if (clock < event.closing) return 'Open'
  return 'Closed'
}

export function compareCode(a, b) {
  return a.code.localeCompare(b.code, 'en', { sensitivity: 'base' })
}

export function getCatalog(events, festival, filters) {
  const query = filters.search.trim().toLocaleLowerCase()
  const filtered = events.filter((event) => {
    if (!event.published) return false
    if (query && !event.title.toLocaleLowerCase().includes(query)) return false
    if (filters.format && event.format !== filters.format) return false
    if (filters.state && eventState(event, festival.clock) !== filters.state) return false
    return true
  })
  const direction = filters.direction || 'asc'
  if (filters.sortBy === 'fee') {
    filtered.sort((a, b) => (a.fee - b.fee) * (direction === 'desc' ? -1 : 1) || compareCode(a, b))
  } else if (filters.sortBy === 'closing') {
    filtered.sort((a, b) => a.closing.localeCompare(b.closing) * (direction === 'desc' ? -1 : 1) || compareCode(a, b))
  } else {
    const stateOrder = { Open: 0, Closed: 1, Upcoming: 2, Cancelled: 3, Draft: 4 }
    filtered.sort((a, b) => stateOrder[eventState(a, festival.clock)] - stateOrder[eventState(b, festival.clock)] || a.closing.localeCompare(b.closing) || compareCode(a, b))
  }
  return filtered
}

export function formatPKR(value) {
  return `PKR ${Number(value).toLocaleString('en-PK')}`
}

export function formatDateTime(value, options = {}) {
  if (!value) return '—'
  const date = new Date(`${value}:00+05:00`)
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true, ...options,
  }).format(date)
}

export function isValidWindow(event, firstDate) {
  if (!event.opening || !event.closing || event.opening >= event.closing) return 'Opening must be before closing.'
  if (event.closing >= `${firstDate}T00:00`) return 'Closing must be strictly before 00:00 on the first festival date.'
  return ''
}

export function validateWorkshopLimit(candidate, events, editingId = null) {
  if (candidate.format !== 'Workshop' || !candidate.published) return ''
  const sameFee = events.filter((event) => event.id !== editingId && event.published && event.format === 'Workshop' && Number(event.fee) === Number(candidate.fee))
  const windows = [...sameFee, candidate].map((event) => ({ start: event.opening, end: event.closing, code: event.code }))
  const startPoints = [...new Set(windows.map((window) => window.start))].sort()
  for (const point of startPoints) {
    const simultaneous = windows.filter((window) => window.start <= point && point < window.end)
    if (simultaneous.length > 2) return `Publishing ${candidate.code} would create more than two overlapping published workshops at ${point.replace('T', ' ')} for ${formatPKR(candidate.fee)}.`
  }
  return ''
}

export function validateEvent(event, festival, events, editingId = null) {
  if (!/^[A-Z0-9]+$/.test(event.code)) return 'Event code must contain only uppercase English letters and digits.'
  if (events.some((item) => item.code === event.code && item.id !== editingId)) return `Event code ${event.code} is already in use.`
  if (!event.title.trim()) return 'Title is required.'
  if (!event.description.trim()) return 'Description is required.'
  if (!['Workshop', 'Competition'].includes(event.format)) return 'Choose Workshop or Competition.'
  if (!Number.isInteger(Number(event.capacity)) || Number(event.capacity) < 1 || Number(event.capacity) > 22) return 'Capacity must be a whole number from 1 to 22.'
  if (!Number.isInteger(Number(event.fee)) || Number(event.fee) < 0 || Number(event.fee) > 5500) return 'Entry fee must be a whole number from PKR 0 to PKR 5,500.'
  const windowError = isValidWindow(event, festival.firstDate)
  if (windowError) return windowError
  return validateWorkshopLimit(event, events, editingId)
}

export function formatInstant(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(new Date(value))
}

export const ENTRY_STATUS_LABELS = {
  confirmed: 'Confirmed',
  waiting: 'Waiting list',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
  'not-entered': 'Not entered',
}
