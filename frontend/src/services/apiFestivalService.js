const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/$/, '')
const TOKEN_KEY = 'utf-festival-access-token-v1'
const SESSION_KEY = 'utf-festival-api-session-v1'

function readToken() {
  try { return localStorage.getItem(TOKEN_KEY) || '' }
  catch { return '' }
}

function storeToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    if (token) throw new Error('Browser storage is unavailable; the sign-in token could not be saved.')
  }
}

function getUserId() {
  try { return localStorage.getItem(SESSION_KEY) || '' }
  catch { return '' }
}

function storeUserId(userId) {
  try {
    if (userId) localStorage.setItem(SESSION_KEY, userId)
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    if (userId) throw new Error('Browser storage is unavailable; the sign-in session could not be saved.')
  }
}

async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = authenticated ? readToken() : ''
  if (token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error(`Could not reach the festival API at ${API_BASE}. Check that the backend is running and VITE_API_URL is correct.`)
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.message || `The festival API returned ${response.status}.`)
    error.status = response.status
    throw error
  }
  return payload
}

function normalizeUser(user) {
  return { ...user, id: String(user.id || user._id), password: '' }
}

function normalizeEvent(event) {
  return {
    ...event,
    id: String(event.id || event._id),
    ownerId: String(event.ownerId?.id || event.ownerId?._id || event.ownerId),
    capacity: Number(event.capacity),
    fee: Number(event.fee),
    registeredCount: Number(event.registeredCount || 0),
  }
}

async function readAllEventPages(path) {
  const first = await request(`${path}${path.includes('?') ? '&' : '?'}page=1`)
  const pages = await Promise.all(Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, index) => request(`${path}${path.includes('?') ? '&' : '?'}page=${index + 2}`)))
  return [...(first.events || []), ...pages.flatMap((page) => page.events || [])]
}

function withOrganizerUsers(events, users) {
  const byId = new Map(users.map((user) => [String(user.id), user]))
  for (const event of events) {
    const id = String(event.ownerId)
    if (id && !byId.has(id) && event.organizerName) {
      byId.set(id, { id, name: event.organizerName, email: '', role: 'Organizer', university: '', division: '' })
    }
  }
  return [...byId.values()]
}

export const apiFestivalService = {
  loadSession() {
    return getUserId()
  },

  persistSession(userId) {
    storeUserId(userId)
  },

  persistState() {},

  async loadState() {
    const token = readToken()
    let currentUser = null
    if (token) {
      try {
        const response = await request('/auth/me')
        currentUser = normalizeUser(response.user)
      } catch (error) {
        if (error.status !== 401) throw error
        storeToken('')
        storeUserId('')
      }
    }

    const { festival: festivalResponse } = await request('/festival')
    const festival = festivalResponse
    let eventRecords
    if (currentUser?.role === 'Admin') {
      eventRecords = await readAllEventPages('/events/admin')
    } else {
      eventRecords = await readAllEventPages('/events')
      if (currentUser?.role === 'Organizer') {
        const owned = await request('/events/mine')
        const merged = new Map(eventRecords.map((event) => [String(event.id), event]))
        for (const event of owned.events || []) merged.set(String(event.id), event)
        eventRecords = [...merged.values()]
      }
    }
    const events = eventRecords.map(normalizeEvent)

    let users = currentUser ? [currentUser] : []
    if (currentUser?.role === 'Admin') {
      const accountList = await request('/users')
      users = (accountList.users || []).map(normalizeUser)
    } else {
      users = withOrganizerUsers(events, users)
    }

    let registrations = []
    if (currentUser?.role === 'Participant') {
      const response = await request('/registrations/mine')
      registrations = (response.registrations || []).map((item) => ({
        id: String(item.id),
        userId: currentUser.id,
        eventId: String(item.eventId),
      }))
    }

    return { festival, users, events, registrations, sessionUserId: currentUser?.id || '' }
  },

  async signIn(_data, email, password) {
    const response = await request('/auth/login', { method: 'POST', body: { email, password }, authenticated: false })
    storeToken(response.accessToken)
    return normalizeUser(response.user)
  },

  async signOut() {
    try {
      if (readToken()) await request('/auth/logout', { method: 'POST' })
    } catch (error) {
      if (error.status !== 401) throw error
    } finally {
      storeToken('')
      storeUserId('')
    }
  },

  async registerParticipant(_data, values) {
    const response = await request('/auth/register', { method: 'POST', body: values, authenticated: false })
    storeToken(response.accessToken)
    return { data: await this.loadState(), user: normalizeUser(response.user) }
  },

  async saveProfile(_data, _user, values) {
    await request('/users/me', { method: 'PUT', body: { name: values.name, university: values.university } })
    return this.loadState()
  },

  async createEvent(_data, _user, values) {
    const { code, title, description, format, capacity, fee, opening, closing } = values
    await request('/events', { method: 'POST', body: { code, title, description, format, capacity, fee, opening, closing } })
    return this.loadState()
  },

  async saveEvent(data, _user, eventId, values) {
    const event = data.events.find((item) => item.id === eventId)
    if (!event) throw new Error('Event not found in the current programme. Refresh and try again.')
    const { title, description, format, capacity, fee, opening, closing } = values
    await request(`/events/${encodeURIComponent(event.code)}`, { method: 'PUT', body: { title, description, format, capacity, fee, opening, closing } })
    return this.loadState()
  },

  async setEventPublication(data, _user, eventId, published) {
    const event = data.events.find((item) => item.id === eventId)
    if (!event) throw new Error('Event not found in the current programme. Refresh and try again.')
    await request(`/events/${encodeURIComponent(event.code)}/publication`, { method: 'PATCH', body: { published } })
    return this.loadState()
  },

  async saveFestival(_data, _user, values) {
    await request('/festival', { method: 'PUT', body: { ...values, clock: _data.festival.clock } })
    return this.loadState()
  },

  async advanceClock(_data, _user, clock) {
    await request('/festival/clock', { method: 'PATCH', body: { clock } })
    return this.loadState()
  },

  async createUser(_data, _user, values) {
    const { name, email, password, role, university } = values
    await request('/users', { method: 'POST', body: { name, email, password, role, university } })
    return this.loadState()
  },

  async registerForEvent(data, _user, eventId) {
    const event = data.events.find((item) => item.id === eventId)
    if (!event) throw new Error('Event not found in the current programme. Refresh and try again.')
    await request(`/registrations/${encodeURIComponent(event.code)}`, { method: 'POST' })
    return this.loadState()
  },
}
