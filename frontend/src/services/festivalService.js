import { seedState } from '../data/seed.js'
import { eventState, isValidWindow, validateEvent } from '../data/rules.js'
import {
  MAX_CONFIRMED_ENTRIES,
  TEAM_MIN_MEMBERS,
  TEAM_MAX_MEMBERS,
  confirmedCounts,
  blockingMemberIds,
  eventStats,
  planSettlement,
  sortClaims,
} from '../data/entryRules.js'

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

// Record times are festival-clock times: the festival clock governs all activity.
function festivalTime(clock) {
  return new Date(`${clock}:00+05:00`).toISOString()
}

function emptyRecords() {
  return { teams: [], invitations: [], entries: [], notices: [], entrySequence: 0 }
}

function recordsOf(data) {
  return data.records || emptyRecords()
}

function presentTeam(data, team) {
  const records = recordsOf(data)
  const usersById = new Map(data.users.map((user) => [user.id, user]))
  const activeEntry = records.entries.find(
    (entry) => entry.teamId === team.id && ['confirmed', 'waiting'].includes(entry.status)
  )
  return {
    id: team.id,
    eventId: team.eventId,
    eventCode: team.eventCode,
    name: team.name,
    captainId: team.captainId,
    captainName: usersById.get(team.captainId)?.name || '',
    members: team.memberIds.map((memberId) => {
      const user = usersById.get(memberId)
      return { userId: memberId, name: user?.name || '', email: user?.email || '' }
    }),
    locked: team.locked,
    outstandingInvitations: records.invitations.filter(
      (item) => item.teamId === team.id && item.status === 'pending'
    ),
    registrationStatus: activeEntry ? activeEntry.status : 'not-entered',
    entryId: activeEntry ? activeEntry.id : null,
  }
}

// The pages read per-user slices; the mock keeps every record and derives
// the signed-in participant's slices from them.
function present(data, userId) {
  const records = recordsOf(data)
  const events = data.events.map((event) => ({ ...event, ...eventStats(event, records.entries) }))
  const myEntries = records.entries
    .filter((entry) => entry.memberIds.includes(userId))
    .sort((a, b) => b.sequence - a.sequence)
  const confirmed = myEntries.filter((entry) => entry.status === 'confirmed').length
  const myNotices = records.notices
    .filter((notice) => notice.recipientId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  return {
    ...data,
    records,
    events,
    teams: records.teams
      .filter((team) => team.memberIds.includes(userId))
      .sort((a, b) => a.eventCode.localeCompare(b.eventCode))
      .map((team) => presentTeam({ ...data, records }, team)),
    invitationsReceived: records.invitations
      .filter((item) => item.recipientId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    invitationsSent: records.invitations
      .filter((item) => item.senderId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    entries: myEntries,
    notices: myNotices,
    unreadCount: myNotices.filter((notice) => !notice.readAt).length,
    allowance: {
      confirmedCount: confirmed,
      remainingAllowance: Math.max(0, MAX_CONFIRMED_ENTRIES - confirmed),
      allowanceLimit: MAX_CONFIRMED_ENTRIES,
    },
  }
}

function cloneRecords(data) {
  return structuredClone(recordsOf(data))
}

function notify(records, notices) {
  for (const notice of notices) {
    records.notices.push({ id: `n-${Date.now()}-${records.notices.length}`, readAt: null, ...notice })
  }
}

function entryLabel(entry) {
  return entry.format === 'Competition'
    ? `team ${entry.teamName} in ${entry.eventCode}`
    : `your entry in ${entry.eventCode}`
}

function entryNotices(entry, type, message, now, reason = '') {
  return entry.roster.map((member) => ({
    recipientId: member.userId,
    type,
    eventCode: entry.eventCode,
    teamId: entry.teamId || null,
    teamName: entry.teamName || '',
    entryId: entry.id,
    message,
    reason,
    createdAt: now,
  }))
}

function applySettlement(data, records, now) {
  const promotions = planSettlement(data.events, records.entries, data.festival.clock)
  for (const promotion of promotions) {
    const entry = records.entries.find((item) => item.id === promotion.id)
    entry.status = 'confirmed'
    entry.confirmedAt = now
    notify(records, entryNotices(
      entry,
      'entry_promoted',
      `Promoted from the waiting list: ${entryLabel(entry)} is now confirmed.`,
      now
    ))
  }
}

function expireClosedEvents(data, records, clock) {
  const now = festivalTime(clock)
  const closed = data.events
    .filter((event) => event.published && event.closing <= clock)
    .sort((a, b) => a.closing.localeCompare(b.closing) || a.code.localeCompare(b.code))
  for (const event of closed) {
    for (const invitation of records.invitations) {
      if (invitation.eventId === event.id && invitation.status === 'pending') {
        invitation.status = 'expired'
        invitation.resolvedAt = now
      }
    }
    for (const entry of records.entries) {
      if (entry.eventId !== event.id || entry.status !== 'waiting') continue
      entry.status = 'expired'
      const team = records.teams.find((item) => item.id === entry.teamId)
      if (team && team.activeEntryId === entry.id) {
        team.locked = false
        team.activeEntryId = null
      }
      notify(records, entryNotices(
        entry,
        'entry_expired',
        `Registration closed for ${entry.eventCode}; the waiting-list entry for ${entryLabel(entry)} has expired.`,
        now
      ))
    }
  }
}

function openCompetition(data, eventId) {
  const event = data.events.find((item) => item.id === eventId && item.published && item.format === 'Competition')
  if (!event) throw new Error('Published competition not found.')
  if (eventState(event, data.festival.clock) !== 'Open') {
    throw new Error('Team changes are permitted only while registration for this competition is open.')
  }
  return event
}

function submitEntry(data, records, event, captain, rosterUsers, team) {
  const now = festivalTime(data.festival.clock)
  applySettlement(data, records, now)
  const activeEntries = records.entries.filter((entry) => ['confirmed', 'waiting'].includes(entry.status))
  const counts = confirmedCounts(activeEntries)
  const occupancy = activeEntries.filter(
    (entry) => entry.eventId === event.id && entry.status === 'confirmed'
  ).length
  const vacancy = occupancy < event.capacity
  const blocking = blockingMemberIds({ memberIds: rosterUsers.map((user) => user.id) }, counts)
  if (vacancy && blocking.length) {
    const names = rosterUsers.filter((user) => blocking.includes(user.id)).map((user) => user.name)
    throw new Error(
      `Request declined: ${names.join(', ')} ha${names.length === 1 ? 's' : 've'} reached the limit of ${MAX_CONFIRMED_ENTRIES} confirmed entries.`
    )
  }
  const status = vacancy ? 'confirmed' : 'waiting'
  records.entrySequence += 1
  const entry = {
    id: `entry-${records.entrySequence}`,
    eventId: event.id,
    eventCode: event.code,
    format: event.format,
    teamId: team ? team.id : null,
    teamName: team ? team.name : '',
    captainId: captain.id,
    captainName: captain.name,
    division: captain.division,
    roster: rosterUsers.map((user) => ({ userId: user.id, name: user.name })),
    memberIds: rosterUsers.map((user) => user.id),
    status,
    submittedAt: now,
    sequence: records.entrySequence,
    confirmedAt: status === 'confirmed' ? now : null,
    withdrawnAt: null,
    withdrawalReason: '',
  }
  records.entries.push(entry)
  if (team) {
    const record = records.teams.find((item) => item.id === team.id)
    record.locked = true
    record.activeEntryId = entry.id
    for (const invitation of records.invitations) {
      if (invitation.teamId === team.id && invitation.status === 'pending') {
        invitation.status = 'expired'
        invitation.resolvedAt = now
      }
    }
  }
  notify(records, entryNotices(
    entry,
    status === 'confirmed' ? 'entry_confirmed' : 'entry_waiting',
    status === 'confirmed'
      ? `Confirmed: ${entryLabel(entry)} has a place.`
      : `${entryLabel(entry)} is on the waiting list for ${event.code}.`,
    now
  ))
  return entry
}

export const festivalService = {
  loadState() {
    let stored = null
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      stored = raw ? JSON.parse(raw) : null
    } catch {
      stored = null
    }
    const base = stored || structuredClone(seedState)
    if (!base.records) {
      base.records = {
        teams: base.teams || [],
        invitations: base.invitations || [],
        entries: base.entries || [],
        notices: base.notices || [],
        entrySequence: base.entrySequence || 0,
      }
    }
    delete base.registrations
    return present(base, this.loadSession())
  },

  persistState(data) {
    const rest = { ...data }
    for (const key of ['teams', 'invitationsReceived', 'invitationsSent', 'entries', 'notices', 'unreadCount', 'allowance']) {
      delete rest[key]
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest))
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
    this.persistSession(user.id)
    return user
  },

  async registerParticipant(data, values) {
    const email = normalizedEmail(values.email)
    if (!validEmail(email)) throw new Error('Enter a valid email address.')
    if (data.users.some((item) => normalizedEmail(item.email) === email)) throw new Error('An account with this email already exists.')
    if (!values.name.trim() || !values.university.trim() || !values.password) throw new Error('Complete all required fields.')
    if (!['A', 'B', 'C'].includes(values.division)) throw new Error('Academic division must be A, B or C.')
    const user = { ...values, id: `u-${Date.now()}`, email, role: 'Participant', name: values.name.trim(), university: values.university.trim() }
    this.persistSession(user.id)
    return { data: present({ ...data, users: [...data.users, user] }, user.id), user }
  },

  async saveProfile(data, user, values) {
    requireRole(user, 'Participant', 'Only participants can update this profile.')
    if (!values.name.trim() || !values.university.trim()) throw new Error('Name and university are required.')
    return present({
      ...data,
      users: data.users.map((item) => item.id === user.id ? { ...item, name: values.name.trim(), university: values.university.trim() } : item),
    }, user.id)
  },

  async createEvent(data, user, values) {
    requireRole(user, 'Organizer', 'Only organizers can create events.')
    const event = { ...values, id: `e-${Date.now()}`, code: values.code.trim(), title: values.title.trim(), description: values.description.trim(), capacity: Number(values.capacity), fee: Number(values.fee), ownerId: user.id, published: false }
    const error = validateEvent(event, data.festival, data.events)
    if (error) throw new Error(error)
    return present({ ...data, events: [...data.events, event] }, user.id)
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
    return present({ ...data, events: data.events.map((item) => item.id === eventId ? updated : item) }, user.id)
  },

  async setEventPublication(data, user, eventId, published) {
    const event = data.events.find((item) => item.id === eventId)
    if (!user || !event || user.role !== 'Organizer' || event.ownerId !== user.id) throw new Error('Only the event owner can publish or unpublish this record.')
    if (data.festival.clock >= event.opening) throw new Error('Events may only be published or unpublished before opening.')
    if (published) {
      const error = validateEvent({ ...event, published: true }, data.festival, data.events, eventId)
      if (error) throw new Error(error)
    }
    return present({
      ...data,
      festival: published ? { ...data.festival, datesLocked: true } : data.festival,
      events: data.events.map((item) => item.id === eventId ? { ...item, published } : item),
    }, user.id)
  },

  async saveFestival(data, user, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    if (!values.title.trim() || !isCalendarDate(values.firstDate)) throw new Error('Enter a festival title and a valid first date.')
    if (values.firstDate !== data.festival.firstDate && data.festival.datesLocked) throw new Error('Festival dates are permanently locked after the first event publication.')
    const festival = { ...data.festival, title: values.title.trim(), firstDate: values.firstDate }
    const invalid = data.events.find((event) => event.opening && event.closing && isValidWindow(event, festival.firstDate))
    if (invalid) throw new Error(`Festival date change would invalidate event ${invalid.code}.`)
    return present({ ...data, festival }, user.id)
  },

  async advanceClock(data, user, clock) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clock) || Number.isNaN(new Date(`${clock}:00+05:00`).getTime()) || clock <= data.festival.clock) {
      throw new Error('Advance Clock must be a valid later date and time than the stored festival clock.')
    }
    const records = cloneRecords(data)
    const next = { ...data, festival: { ...data.festival, clock }, records }
    expireClosedEvents(next, records, clock)
    return present(next, user.id)
  },

  async createUser(data, user, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const email = normalizedEmail(values.email)
    if (!values.name.trim() || !validEmail(email) || !values.password || !values.university.trim()) throw new Error('Enter a name, valid email, password and university.')
    if (!['Organizer', 'Judge'].includes(values.role)) throw new Error('Only Organizer and Judge accounts can be created here.')
    if (data.users.some((item) => normalizedEmail(item.email) === email)) throw new Error('An account with this email already exists.')
    const created = { ...values, id: `u-${Date.now()}`, name: values.name.trim(), email, university: values.university.trim(), division: '' }
    return present({ ...data, users: [...data.users, created] }, user.id)
  },

  async formTeam(data, user, eventCode, name) {
    requireRole(user, 'Participant', 'Sign in as a participant to form a team.')
    if (!name.trim()) throw new Error('A team name is required.')
    const event = data.events.find(
      (item) => item.code === String(eventCode).trim().toUpperCase() && item.published && item.format === 'Competition'
    )
    if (!event) throw new Error('Published competition not found.')
    if (eventState(event, data.festival.clock) !== 'Open') {
      throw new Error('Teams may be formed only while registration for this competition is open.')
    }
    const records = cloneRecords(data)
    if (records.teams.some((team) => team.eventId === event.id && team.memberIds.includes(user.id))) {
      throw new Error(`You already belong to a team in ${event.code}.`)
    }
    const now = festivalTime(data.festival.clock)
    records.teams.push({
      id: `team-${Date.now()}`,
      eventId: event.id,
      eventCode: event.code,
      name: name.trim(),
      captainId: user.id,
      memberIds: [user.id],
      locked: false,
      activeEntryId: null,
    })
    for (const invitation of records.invitations) {
      if (invitation.eventId === event.id && invitation.recipientId === user.id && invitation.status === 'pending') {
        invitation.status = 'expired'
        invitation.resolvedAt = now
      }
    }
    return present({ ...data, records }, user.id)
  },

  async inviteToTeam(data, user, teamId, email) {
    requireRole(user, 'Participant', 'Sign in as a participant to invite team members.')
    const normalized = normalizedEmail(email)
    if (!validEmail(normalized)) throw new Error('Enter a valid email address.')
    const records = cloneRecords(data)
    const team = records.teams.find((item) => item.id === teamId)
    if (!team) throw new Error('Team not found.')
    if (team.captainId !== user.id) throw new Error('Only the captain may invite participants to this team.')
    if (team.locked) throw new Error('This team roster is locked by its entry.')
    const event = openCompetition(data, team.eventId)
    if (team.memberIds.length >= TEAM_MAX_MEMBERS) {
      throw new Error(`A team may have at most ${TEAM_MAX_MEMBERS} members.`)
    }
    const recipient = data.users.find((item) => normalizedEmail(item.email) === normalized)
    if (!recipient || recipient.role !== 'Participant') {
      throw new Error('No registered participant account uses that email address.')
    }
    if (team.memberIds.includes(recipient.id)) {
      throw new Error('That participant is already a member of this team.')
    }
    if (records.invitations.some(
      (item) => item.teamId === team.id && item.recipientId === recipient.id && item.status === 'pending'
    )) {
      throw new Error('This team already has an outstanding invitation for that participant.')
    }
    const now = festivalTime(data.festival.clock)
    records.invitations.push({
      id: `inv-${Date.now()}-${records.invitations.length}`,
      teamId: team.id,
      eventId: event.id,
      eventCode: event.code,
      teamName: team.name,
      senderId: user.id,
      senderName: user.name,
      recipientId: recipient.id,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      status: 'pending',
      createdAt: now,
      resolvedAt: null,
    })
    notify(records, [{
      recipientId: recipient.id,
      type: 'invitation_received',
      eventCode: event.code,
      teamId: team.id,
      teamName: team.name,
      entryId: null,
      message: `${user.name} invited you to join team ${team.name} in ${event.code}.`,
      reason: '',
      createdAt: now,
    }])
    return present({ ...data, records }, user.id)
  },

  async revokeInvitation(data, user, invitationId) {
    requireRole(user, 'Participant', 'Sign in as a participant to revoke an invitation.')
    const records = cloneRecords(data)
    const invitation = records.invitations.find((item) => item.id === invitationId)
    if (!invitation) throw new Error('Invitation not found.')
    const team = records.teams.find((item) => item.id === invitation.teamId)
    if (!team || team.captainId !== user.id) throw new Error('Only the captain may revoke this invitation.')
    if (invitation.status !== 'pending') throw new Error('Only an outstanding invitation can be revoked.')
    const now = festivalTime(data.festival.clock)
    invitation.status = 'revoked'
    invitation.resolvedAt = now
    notify(records, [{
      recipientId: invitation.recipientId,
      type: 'invitation_revoked',
      eventCode: invitation.eventCode,
      teamId: invitation.teamId,
      teamName: invitation.teamName,
      entryId: null,
      message: `Your invitation to join team ${invitation.teamName} in ${invitation.eventCode} was revoked.`,
      reason: '',
      createdAt: now,
    }])
    return present({ ...data, records }, user.id)
  },

  async acceptInvitation(data, user, invitationId) {
    requireRole(user, 'Participant', 'Sign in as a participant to accept an invitation.')
    const records = cloneRecords(data)
    const invitation = records.invitations.find((item) => item.id === invitationId)
    if (!invitation) throw new Error('Invitation not found.')
    if (invitation.recipientId !== user.id) throw new Error('Only the invitation recipient may accept it.')
    if (invitation.status !== 'pending') throw new Error('This invitation is no longer outstanding.')
    const team = records.teams.find((item) => item.id === invitation.teamId)
    if (!team) throw new Error('Team not found.')
    if (team.locked) throw new Error('This team roster is locked by its entry.')
    openCompetition(data, team.eventId)
    if (team.memberIds.length >= TEAM_MAX_MEMBERS) {
      throw new Error(`A team may have at most ${TEAM_MAX_MEMBERS} members.`)
    }
    if (records.teams.some(
      (item) => item.eventId === team.eventId && item.id !== team.id && item.memberIds.includes(user.id)
    )) {
      throw new Error(`You already belong to a team in ${team.eventCode}.`)
    }
    const now = festivalTime(data.festival.clock)
    team.memberIds.push(user.id)
    invitation.status = 'accepted'
    invitation.resolvedAt = now
    for (const other of records.invitations) {
      if (other.eventId === team.eventId && other.recipientId === user.id && other.status === 'pending') {
        other.status = 'expired'
        other.resolvedAt = now
      }
    }
    notify(records, [{
      recipientId: team.captainId,
      type: 'invitation_accepted',
      eventCode: team.eventCode,
      teamId: team.id,
      teamName: team.name,
      entryId: null,
      message: `${user.name} accepted your invitation to join team ${team.name} in ${team.eventCode}.`,
      reason: '',
      createdAt: now,
    }])
    return present({ ...data, records }, user.id)
  },

  async declineInvitation(data, user, invitationId) {
    requireRole(user, 'Participant', 'Sign in as a participant to decline an invitation.')
    const records = cloneRecords(data)
    const invitation = records.invitations.find((item) => item.id === invitationId)
    if (!invitation) throw new Error('Invitation not found.')
    if (invitation.recipientId !== user.id) throw new Error('Only the invitation recipient may decline it.')
    if (invitation.status !== 'pending') throw new Error('This invitation is no longer outstanding.')
    const now = festivalTime(data.festival.clock)
    invitation.status = 'declined'
    invitation.resolvedAt = now
    const team = records.teams.find((item) => item.id === invitation.teamId)
    if (team) {
      notify(records, [{
        recipientId: team.captainId,
        type: 'invitation_declined',
        eventCode: invitation.eventCode,
        teamId: invitation.teamId,
        teamName: invitation.teamName,
        entryId: null,
        message: `${user.name} declined your invitation to join team ${invitation.teamName} in ${invitation.eventCode}.`,
        reason: '',
        createdAt: now,
      }])
    }
    return present({ ...data, records }, user.id)
  },

  async leaveTeam(data, user, teamId) {
    requireRole(user, 'Participant', 'Sign in as a participant to leave a team.')
    const records = cloneRecords(data)
    const team = records.teams.find((item) => item.id === teamId)
    if (!team) throw new Error('Team not found.')
    if (!team.memberIds.includes(user.id)) throw new Error('You are not a member of this team.')
    if (team.locked) throw new Error('Members may leave only while the roster is unlocked.')
    openCompetition(data, team.eventId)
    if (team.captainId === user.id) {
      throw new Error('Transfer the captaincy to another accepted member before leaving.')
    }
    team.memberIds = team.memberIds.filter((memberId) => memberId !== user.id)
    return present({ ...data, records }, user.id)
  },

  async transferCaptaincy(data, user, teamId, memberId) {
    requireRole(user, 'Participant', 'Sign in as a participant to transfer the captaincy.')
    const records = cloneRecords(data)
    const team = records.teams.find((item) => item.id === teamId)
    if (!team) throw new Error('Team not found.')
    if (team.captainId !== user.id) throw new Error('Only the captain may transfer the captaincy.')
    if (team.locked) throw new Error('The captaincy is locked by this team entry.')
    openCompetition(data, team.eventId)
    if (memberId === user.id || !team.memberIds.includes(memberId)) {
      throw new Error('Choose another accepted member of this team as captain.')
    }
    team.captainId = memberId
    return present({ ...data, records }, user.id)
  },

  async requestWorkshopEntry(data, user, eventId) {
    requireRole(user, 'Participant', 'Sign in as a participant to request a place.')
    const event = data.events.find((item) => item.id === eventId && item.published && item.format === 'Workshop')
    if (!event) throw new Error('Published workshop not found.')
    if (eventState(event, data.festival.clock) !== 'Open') {
      throw new Error('Entries are accepted only while registration for this workshop is open.')
    }
    const records = cloneRecords(data)
    const existing = records.entries.find(
      (entry) => entry.eventId === event.id && entry.memberIds.includes(user.id)
        && ['confirmed', 'waiting'].includes(entry.status)
    )
    if (existing) return present({ ...data, records }, user.id)
    submitEntry(data, records, event, user, [user], null)
    return present({ ...data, records }, user.id)
  },

  async enterTeam(data, user, teamId) {
    requireRole(user, 'Participant', 'Sign in as a participant to enter a team.')
    const records = cloneRecords(data)
    const team = records.teams.find((item) => item.id === teamId)
    if (!team) throw new Error('Team not found.')
    if (team.captainId !== user.id) throw new Error('Only the captain may enter this team.')
    if (team.locked && team.activeEntryId) {
      const existing = records.entries.find((entry) => entry.id === team.activeEntryId)
      if (existing && ['confirmed', 'waiting'].includes(existing.status)) {
        return present({ ...data, records }, user.id)
      }
    }
    const event = data.events.find((item) => item.id === team.eventId && item.published)
    if (!event) throw new Error('Published competition not found.')
    if (eventState(event, data.festival.clock) !== 'Open') {
      throw new Error('Entries are accepted only while registration for this competition is open.')
    }
    if (team.memberIds.length < TEAM_MIN_MEMBERS || team.memberIds.length > TEAM_MAX_MEMBERS) {
      throw new Error(`A team entry must submit ${TEAM_MIN_MEMBERS} to ${TEAM_MAX_MEMBERS} accepted members together.`)
    }
    const clash = records.entries.find(
      (entry) => entry.eventId === event.id && ['confirmed', 'waiting'].includes(entry.status)
        && entry.memberIds.some((memberId) => team.memberIds.includes(memberId))
    )
    if (clash) throw new Error('A member of this team already has an active entry in this competition.')
    const usersById = new Map(data.users.map((item) => [item.id, item]))
    const rosterUsers = team.memberIds.map((memberId) => usersById.get(memberId))
    submitEntry(data, records, event, usersById.get(team.captainId), rosterUsers, team)
    return present({ ...data, records }, user.id)
  },

  async withdrawEntry(data, user, entryId, reason = '') {
    const records = cloneRecords(data)
    const entry = records.entries.find((item) => item.id === entryId)
    if (!entry) throw new Error('Entry not found.')
    const event = data.events.find((item) => item.id === entry.eventId)
    if (!event) throw new Error('Event not found.')
    const isEntrantOrCaptain = entry.captainId === user?.id
    const isOwner = event.ownerId === user?.id
    if (!isEntrantOrCaptain && !isOwner) {
      throw new Error('Only the entrant, the recorded captain or the event owner may withdraw this entry.')
    }
    if (!['confirmed', 'waiting'].includes(entry.status)) {
      return present({ ...data, records }, user.id)
    }
    if (data.festival.clock >= event.closing) {
      throw new Error('Entries may be withdrawn only before registration closes.')
    }
    const trimmedReason = typeof reason === 'string' ? reason.trim() : ''
    if (isOwner && !isEntrantOrCaptain && !trimmedReason) {
      throw new Error('The event owner must give a reason for withdrawing an entry.')
    }
    const now = festivalTime(data.festival.clock)
    entry.status = 'withdrawn'
    entry.withdrawnAt = now
    entry.withdrawalReason = trimmedReason
    const team = records.teams.find((item) => item.id === entry.teamId)
    if (team && team.activeEntryId === entry.id) {
      team.locked = false
      team.activeEntryId = null
    }
    notify(records, entryNotices(
      entry,
      'entry_withdrawn',
      `Withdrawn: ${entryLabel(entry)} was withdrawn from ${entry.eventCode}.${trimmedReason ? ` Reason: ${trimmedReason}` : ''}`,
      now,
      trimmedReason
    ))
    applySettlement(data, records, now)
    return present({ ...data, records }, user.id)
  },

  async markNoticeRead(data, user, noticeId) {
    requireRole(user, 'Participant', 'Sign in as a participant to read notices.')
    const records = cloneRecords(data)
    const notice = records.notices.find((item) => item.id === noticeId && item.recipientId === user.id)
    if (!notice) throw new Error('Notice not found.')
    if (!notice.readAt) notice.readAt = festivalTime(data.festival.clock)
    return present({ ...data, records }, user.id)
  },

  async loadClaims(data, user, eventCode) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const event = data.events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may inspect only their own events.')
    const records = recordsOf(data)
    const active = records.entries.filter(
      (entry) => entry.eventId === event.id && ['confirmed', 'waiting'].includes(entry.status)
    )
    const counts = confirmedCounts(records.entries.filter((entry) => entry.status === 'confirmed'))
    const confirmed = active.filter((entry) => entry.status === 'confirmed').sort((a, b) => a.sequence - b.sequence)
    const waiting = sortClaims(active.filter((entry) => entry.status === 'waiting'))
    const claims = [...confirmed, ...waiting].map((entry, index) => {
      const blockingIds = entry.status === 'waiting' ? blockingMemberIds(entry, counts) : []
      return {
        ...entry,
        queuePosition: entry.status === 'waiting' ? waiting.indexOf(entry) + 1 : null,
        claimOrder: index + 1,
        blockingMembers: entry.roster
          .filter((member) => blockingIds.includes(member.userId))
          .map((member) => ({ userId: member.userId, name: member.name })),
      }
    })
    return {
      event: {
        id: event.id, code: event.code, title: event.title, format: event.format,
        capacity: event.capacity, fee: event.fee, opening: event.opening,
        closing: event.closing, published: event.published,
      },
      capacity: event.capacity,
      occupancy: confirmed.length,
      vacancies: Math.max(0, event.capacity - confirmed.length),
      queueSize: waiting.length,
      claims,
    }
  },
}
