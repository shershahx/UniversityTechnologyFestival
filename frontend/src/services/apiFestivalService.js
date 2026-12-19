const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/$/, '')
const TOKEN_KEY = 'utf-festival-access-token-v1'
const SESSION_KEY = 'utf-festival-api-session-v1'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function createIdempotencyKey() {
  const browserCrypto = globalThis.crypto
  if (browserCrypto && typeof browserCrypto.randomUUID === 'function') {
    return browserCrypto.randomUUID()
  }
  if (browserCrypto && typeof browserCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    browserCrypto.getRandomValues(bytes)
    return `utf-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  return `utf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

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
  const normalizedMethod = method.toUpperCase()
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = authenticated ? readToken() : ''
  if (token) headers.Authorization = `Bearer ${token}`
  // One action/request gets one key. If the connection drops after the server
  // commits the mutation, the bounded retry replays that same outcome instead
  // of creating a second payment, allocation, notification, or other effect.
  const idempotencyKey = SAFE_METHODS.has(normalizedMethod) ? '' : createIdempotencyKey()
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  const serializedBody = body === undefined ? undefined : JSON.stringify(body)

  let response
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method: normalizedMethod,
        headers,
        body: serializedBody,
      })
      break
    } catch (error) {
      if (attempt === 1) {
        throw new Error(`Could not reach the festival API at ${API_BASE}. Check that the backend is running and VITE_API_URL is correct.`, { cause: error })
      }
    }
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.message || `The festival API returned ${response.status}.`)
    error.status = response.status
    if (payload.conflicts) error.conflicts = payload.conflicts
    if ('currentAllocation' in payload) error.currentAllocation = payload.currentAllocation
    if ('allocationVersion' in payload) error.allocationVersion = payload.allocationVersion
    if ('currentRankingVersion' in payload) error.currentRankingVersion = payload.currentRankingVersion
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
    occupancy: Number(event.occupancy ?? event.registeredCount ?? 0),
    vacancies: Number(event.vacancies ?? Math.max(0, Number(event.capacity) - Number(event.registeredCount || 0))),
    queueSize: Number(event.queueSize || 0),
    allocation: event.allocation || null,
    allocationVersion: Number(event.allocationVersion || 0),
    judgeIds: (event.judgeIds || []).map(String),
    attendanceOpenedAt: event.attendanceOpenedAt || null,
    attendanceFinalAt: event.attendanceFinalAt || null,
    cancelledAt: event.cancelledAt || null,
    firstResultsPublishedAt: event.firstResultsPublishedAt || null,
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

    let teams = []
    let invitationsReceived = []
    let invitationsSent = []
    let entries = []
    let notices = []
    let unreadCount = 0
    let allowance = { confirmedCount: 0, remainingAllowance: 4, allowanceLimit: 4 }
    if (currentUser?.role === 'Participant') {
      const [teamList, received, sent, myEntries, myNotices] = await Promise.all([
        request('/teams/mine'),
        request('/invitations/received'),
        request('/invitations/sent'),
        request('/entries/mine'),
        request('/notices/mine'),
      ])
      teams = teamList.teams || []
      invitationsReceived = received.invitations || []
      invitationsSent = sent.invitations || []
      entries = myEntries.entries || []
      notices = myNotices.notices || []
      unreadCount = myNotices.unreadCount || 0
      allowance = {
        confirmedCount: myEntries.confirmedCount || 0,
        remainingAllowance: myEntries.remainingAllowance ?? 4,
        allowanceLimit: myEntries.allowanceLimit || 4,
      }
    }

    const { venues } = await request('/venues', { authenticated: false })
    let judgeCompetitions = []
    if (currentUser?.role === 'Judge') {
      const response = await request('/judge/competitions')
      judgeCompetitions = response.competitions || []
    }

    return {
      festival, users, events, teams, invitationsReceived, invitationsSent,
      entries, notices, unreadCount, allowance,
      venues: venues || [],
      judgeCompetitions,
      sessionUserId: currentUser?.id || '',
    }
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

  async formTeam(_data, _user, eventCode, name) {
    await request('/teams', { method: 'POST', body: { eventCode, name } })
    return this.loadState()
  },

  async inviteToTeam(_data, _user, teamId, email) {
    await request(`/teams/${encodeURIComponent(teamId)}/invitations`, { method: 'POST', body: { email } })
    return this.loadState()
  },

  async revokeInvitation(_data, _user, invitationId) {
    await request(`/invitations/${encodeURIComponent(invitationId)}/revoke`, { method: 'POST' })
    return this.loadState()
  },

  async acceptInvitation(_data, _user, invitationId) {
    await request(`/invitations/${encodeURIComponent(invitationId)}/accept`, { method: 'POST' })
    return this.loadState()
  },

  async declineInvitation(_data, _user, invitationId) {
    await request(`/invitations/${encodeURIComponent(invitationId)}/decline`, { method: 'POST' })
    return this.loadState()
  },

  async leaveTeam(_data, _user, teamId) {
    await request(`/teams/${encodeURIComponent(teamId)}/leave`, { method: 'POST' })
    return this.loadState()
  },

  async transferCaptaincy(_data, _user, teamId, memberId) {
    await request(`/teams/${encodeURIComponent(teamId)}/transfer-captaincy`, { method: 'POST', body: { memberId } })
    return this.loadState()
  },

  async requestWorkshopEntry(data, _user, eventId) {
    const event = data.events.find((item) => item.id === eventId)
    if (!event) throw new Error('Event not found in the current programme. Refresh and try again.')
    await request(`/entries/workshop/${encodeURIComponent(event.code)}`, { method: 'POST' })
    return this.loadState()
  },

  async enterTeam(_data, _user, teamId) {
    await request(`/teams/${encodeURIComponent(teamId)}/enter`, { method: 'POST' })
    return this.loadState()
  },

  async withdrawEntry(_data, _user, entryId, reason = '') {
    await request(`/entries/${encodeURIComponent(entryId)}/withdraw`, { method: 'POST', body: { reason } })
    return this.loadState()
  },

  async markNoticeRead(_data, _user, noticeId) {
    await request(`/notices/${encodeURIComponent(noticeId)}/read`, { method: 'POST' })
    return this.loadState()
  },

  async loadClaims(_data, _user, eventCode) {
    return request(`/events/${encodeURIComponent(eventCode)}/claims`)
  },
  async createVenue(_data, _user, values) {
    await request('/venues', { method: 'POST', body: values })
    return this.loadState()
  },

  async updateVenue(_data, _user, venueId, values) {
    await request(`/venues/${venueId}`, { method: 'PUT', body: values })
    return this.loadState()
  },

  async loadProgram() {
    return request('/events/program', { authenticated: false })
  },

  async loadAllocation(_data, _user, eventCode) {
    return request(`/events/${encodeURIComponent(eventCode)}/allocation`)
  },

  async allocateEvent(_data, _user, eventCode, values) {
    const response = await request(`/events/${encodeURIComponent(eventCode)}/allocation`, {
      method: 'POST',
      body: values,
    })
    return {
      data: await this.loadState(),
      allocation: response.allocation,
      allocationVersion: response.allocationVersion,
    }
  },

  async loadJudges() {
    return request('/users/judges')
  },

  async assignJudges(_data, _user, eventCode, judgeIds) {
    await request(`/events/${encodeURIComponent(eventCode)}/judges`, {
      method: 'PUT',
      body: { judgeIds },
    })
    return this.loadState()
  },

  async loadAttendance(_data, _user, eventCode) {
    return request(`/events/${encodeURIComponent(eventCode)}/attendance`)
  },

  async openAttendance(_data, _user, eventCode) {
    const attendance = await request(`/events/${encodeURIComponent(eventCode)}/attendance/open`, { method: 'POST' })
    return { data: await this.loadState(), attendance }
  },

  async saveAttendance(_data, _user, eventCode, decisions) {
    const attendance = await request(`/events/${encodeURIComponent(eventCode)}/attendance`, {
      method: 'PUT',
      body: { decisions },
    })
    return { data: await this.loadState(), attendance }
  },

  async finaliseAttendance(_data, _user, eventCode) {
    const attendance = await request(`/events/${encodeURIComponent(eventCode)}/attendance/finalise`, { method: 'POST' })
    return { data: await this.loadState(), attendance }
  },

  async submitPayment(_data, _user, entryId, reference) {
    await request(`/entries/${encodeURIComponent(entryId)}/payments`, {
      method: 'POST',
      body: { reference },
    })
    return this.loadState()
  },

  async loadPayments(_data, _user, filters = {}) {
    const query = new URLSearchParams()
    if (filters.status) query.set('status', filters.status)
    if (filters.eventCode) query.set('eventCode', filters.eventCode)
    return request(`/admin/payments${query.toString() ? `?${query}` : ''}`)
  },

  async decidePayment(_data, _user, paymentId, decision, reason = '') {
    await request(`/admin/payments/${encodeURIComponent(paymentId)}/${decision === 'verified' ? 'verify' : 'reject'}`, {
      method: 'POST',
      body: decision === 'rejected' ? { reason } : {},
    })
    return this.loadState()
  },

  async payRefundInstallment(_data, _user, entryId, transactionId, amount) {
    await request(`/admin/entries/${encodeURIComponent(entryId)}/refund-installments`, {
      method: 'POST',
      body: { transactionId, amount: Number(amount) },
    })
    return this.loadState()
  },

  async statementLookup(_data, _user, query) {
    const params = new URLSearchParams()
    if (query.entryId) params.set('entryId', query.entryId)
    if (query.reference) params.set('reference', query.reference)
    return request(`/admin/statement?${params}`)
  },

  async financialReport(_data, _user, filters = {}) {
    const query = new URLSearchParams()
    if (filters.organizerId) query.set('organizerId', filters.organizerId)
    if (filters.eventCode) query.set('eventCode', filters.eventCode)
    return request(`/admin/reports${query.toString() ? `?${query}` : ''}`)
  },

  async cancelEvent(_data, _user, eventCode) {
    await request(`/events/${encodeURIComponent(eventCode)}/cancel`, { method: 'POST' })
    return this.loadState()
  },

  async auditTrace(_data, _user, filters = {}) {
    const query = new URLSearchParams()
    if (filters.eventCode) query.set('eventCode', filters.eventCode)
    if (filters.category) query.set('category', filters.category)
    return request(`/admin/audit${query.toString() ? `?${query}` : ''}`)
  },

  async saveDraft(_data, _user, eventCode, entryId, scores) {
    await request(`/judge/competitions/${encodeURIComponent(eventCode)}/entries/${encodeURIComponent(entryId)}/draft`, {
      method: 'PUT',
      body: { scores },
    })
    return this.loadState()
  },

  async submitEvaluation(_data, _user, eventCode, entryId, scores) {
    await request(`/judge/competitions/${encodeURIComponent(eventCode)}/entries/${encodeURIComponent(entryId)}/submit`, {
      method: 'POST',
      body: { scores },
    })
    return this.loadState()
  },

  async publishResults(_data, _user, eventCode) {
    const response = await request(`/events/${encodeURIComponent(eventCode)}/results/publish`, { method: 'POST' })
    return { data: await this.loadState(), publication: response.publication }
  },

  async loadResults(_data, eventCode, version) {
    const query = version ? `?version=${encodeURIComponent(version)}` : ''
    return request(`/events/${encodeURIComponent(eventCode)}/results${query}`, { authenticated: false })
  },

  async submitAppeal(_data, _user, eventCode, criterion, grounds) {
    await request(`/events/${encodeURIComponent(eventCode)}/appeals`, {
      method: 'POST',
      body: { criterion, grounds },
    })
    return this.loadState()
  },

  async loadAppeals(_data, _user, filters = {}) {
    const query = new URLSearchParams()
    if (filters.eventCode) query.set('eventCode', filters.eventCode)
    if (filters.status) query.set('status', filters.status)
    return request(`/admin/appeals${query.toString() ? `?${query}` : ''}`)
  },

  async ruleAppeal(_data, _user, appealId, values) {
    await request(`/admin/appeals/${encodeURIComponent(appealId)}/rule`, {
      method: 'POST',
      body: values,
    })
    return this.loadState()
  },

}
