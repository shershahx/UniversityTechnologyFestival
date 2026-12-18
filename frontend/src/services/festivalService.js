import { seedState } from '../data/seed.js'
import { eventState, isValidWindow, validateEvent } from '../data/rules.js'

const STORAGE_KEY = 'utf-festival-app-v1'
const SESSION_KEY = 'utf-festival-session-v1'

function normalizedEmail(email) {
  return String(email || '').trim().toLocaleLowerCase()
}

function requireRole(user, role, reason = `${role} access is required.`) {
  if (!user || user.role !== role) throw new Error(reason)
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export const festivalService = {
  loadState() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      return stored ? JSON.parse(stored) : seedState
    } catch {
      return seedState
    }
  },

  persistState(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  },

  loadSession() {
    try { return localStorage.getItem(SESSION_KEY) || '' }
    catch { return '' }
  },

  persistSession(userId) {
    if (userId) localStorage.setItem(SESSION_KEY, userId)
    else localStorage.removeItem(SESSION_KEY)
  },

  async signOut() {},

  async signIn(data, email, password) {
    const normalized = normalizedEmail(email)
    const user = data.users.find((item) => normalizedEmail(item.email) === normalized && item.password === password)
    if (!user) throw new Error('Email or password is incorrect.')
    return user
  },

  async registerParticipant(data, values) {
    const email = normalizedEmail(values.email)
    if (!validEmail(email)) throw new Error('Enter a valid email address.')
    if (data.users.some((item) => normalizedEmail(item.email) === email)) throw new Error('An account with this email already exists.')
    if (!values.name.trim() || !values.university.trim() || !values.password) throw new Error('Complete all required fields.')
    if (!['A', 'B', 'C'].includes(values.division)) throw new Error('Academic division must be A, B or C.')
    const user = { ...values, id: `u-${Date.now()}`, email, role: 'Participant', name: values.name.trim(), university: values.university.trim() }
    return { data: { ...data, users: [...data.users, user] }, user }
  },

  async saveProfile(data, user, values) {
    requireRole(user, 'Participant', 'Only participants can update this profile.')
    if (!values.name.trim() || !values.university.trim()) throw new Error('Name and university are required.')
    return { ...data, users: data.users.map((item) => item.id === user.id ? { ...item, name: values.name.trim(), university: values.university.trim() } : item) }
  },

  async createEvent(data, user, values) {
    requireRole(user, 'Organizer', 'Only organizers can create events.')
    const event = { ...values, id: `e-${Date.now()}`, code: values.code.trim(), title: values.title.trim(), description: values.description.trim(), capacity: Number(values.capacity), fee: Number(values.fee), ownerId: user.id, published: false }
    const error = validateEvent(event, data.festival, data.events)
    if (error) throw new Error(error)
    return { ...data, events: [...data.events, event] }
  },

  async saveEvent(data, user, eventId, values) {
    const original = data.events.find((item) => item.id === eventId)
    if (!user || !original || user.role !== 'Organizer' || original.ownerId !== user.id) throw new Error('Only the event owner can edit this record.')
    if (original.published && data.festival.clock >= original.opening && (values.opening !== original.opening || values.closing !== original.closing || Number(values.capacity) !== original.capacity || Number(values.fee) !== original.fee || values.format !== original.format || values.code !== original.code)) {
      throw new Error('After a published event opens, only Title and Description can be changed.')
    }
    const updated = { ...original, ...values, code: original.code, title: values.title.trim(), description: values.description.trim(), capacity: Number(values.capacity), fee: Number(values.fee) }
    const error = validateEvent(updated, data.festival, data.events, eventId)
    if (error) throw new Error(error)
    return { ...data, events: data.events.map((item) => item.id === eventId ? updated : item) }
  },

  async setEventPublication(data, user, eventId, published) {
    const event = data.events.find((item) => item.id === eventId)
    if (!user || !event || user.role !== 'Organizer' || event.ownerId !== user.id) throw new Error('Only the event owner can publish or unpublish this record.')
    if (data.festival.clock >= event.opening) throw new Error('Events may only be published or unpublished before opening.')
    if (published) {
      const error = validateEvent({ ...event, published: true }, data.festival, data.events, eventId)
      if (error) throw new Error(error)
    }
    return {
      ...data,
      festival: published ? { ...data.festival, datesLocked: true } : data.festival,
      events: data.events.map((item) => item.id === eventId ? { ...item, published } : item),
    }
  },

  async saveFestival(data, user, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    if (!values.title.trim() || !isCalendarDate(values.firstDate)) throw new Error('Enter a festival title and a valid first date.')
    if (values.firstDate !== data.festival.firstDate && data.festival.datesLocked) throw new Error('Festival dates are permanently locked after the first event publication.')
    const festival = { ...data.festival, title: values.title.trim(), firstDate: values.firstDate }
    const invalid = data.events.find((event) => event.opening && event.closing && isValidWindow(event, festival.firstDate))
    if (invalid) throw new Error(`Festival date change would invalidate event ${invalid.code}.`)
    return { ...data, festival }
  },

  async advanceClock(data, user, clock) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clock) || Number.isNaN(new Date(`${clock}:00+05:00`).getTime()) || clock <= data.festival.clock) {
      throw new Error('Advance Clock must be a valid later date and time than the stored festival clock.')
    }
    return { ...data, festival: { ...data.festival, clock } }
  },

  async createUser(data, user, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const email = normalizedEmail(values.email)
    if (!values.name.trim() || !validEmail(email) || !values.password || !values.university.trim()) throw new Error('Enter a name, valid email, password and university.')
    if (!['Organizer', 'Judge'].includes(values.role)) throw new Error('Only Organizer and Judge accounts can be created here.')
    if (data.users.some((item) => normalizedEmail(item.email) === email)) throw new Error('An account with this email already exists.')
    const created = { ...values, id: `u-${Date.now()}`, name: values.name.trim(), email, university: values.university.trim(), division: '' }
    return { ...data, users: [...data.users, created] }
  },

  async registerForEvent(data, user, eventId) {
    requireRole(user, 'Participant', 'Sign in as a participant to register for an event.')
    const event = data.events.find((item) => item.id === eventId && item.published)
    if (!event) throw new Error('This event is not available.')
    if (eventState(event, data.festival.clock) !== 'Open') throw new Error('Registration is not open for this event.')
    if (data.registrations.some((item) => item.userId === user.id && item.eventId === event.id)) throw new Error('You are already registered for this event.')
    const count = data.registrations.filter((item) => item.eventId === event.id).length
    if (count >= event.capacity) throw new Error('This event has reached capacity.')
    return { ...data, registrations: [...data.registrations, { id: `r-${Date.now()}`, userId: user.id, eventId: event.id }] }
  },
}
