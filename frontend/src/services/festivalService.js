import { seedState } from '../data/seed.js'
import { eventState, isValidWindow, validateEvent } from '../data/rules.js'
import {
  MAX_CONFIRMED_ENTRIES,
  TEAM_MIN_MEMBERS,
  TEAM_MAX_MEMBERS,
  confirmedCounts,
  blockingMemberIds,
  eventStats,
  hasScheduleConflict,
  memberSessionsFrom,
  planSettlement,
  sortClaims,
} from '../data/entryRules.js'
import { invoiceAmounts, refundEntitlement } from '../data/financeRules.js'
import {
  festivalDays,
  qualification,
  seatsRequired,
  sessionsOverlap,
  validateSession,
} from '../data/scheduleRules.js'
import { CRITERIA, criterionAverages, rankTeams } from '../data/resultsRules.js'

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
  return {
    teams: [], invitations: [], entries: [], notices: [], entrySequence: 0,
    venues: [], invoices: [], payments: [], installments: [],
    evaluations: [], publications: [], appeals: [], audit: [],
  }
}

function withRecordDefaults(records) {
  return { ...emptyRecords(), ...(records || {}) }
}

function recordsOf(data) {
  return withRecordDefaults(data.records)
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
  const events = data.events.map((event) => ({
    allocation: null,
    allocationVersion: 0,
    judgeIds: [],
    attendanceOpenedAt: null,
    attendanceFinalAt: null,
    cancelledAt: null,
    firstResultsPublishedAt: null,
    ...event,
    ...eventStats(event, records.entries),
  }))
  const presentedData = { ...data, events, records }
  const myEntries = records.entries
    .filter((entry) => entry.memberIds.includes(userId))
    .sort((a, b) => b.sequence - a.sequence)
    .map((entry) => {
      const event = events.find((item) => item.id === entry.eventId)
      let standing = null
      if (event && event.format === 'Competition' && event.attendanceFinalAt && entry.status === 'confirmed') {
        const team = eligibleTeams(presentedData, records, event)
          .find((item) => item.entry.id === entry.id)
        if (team) {
          standing = {
            qualified: team.qualified,
            exclusionReason: team.reason,
            presentCount: team.presentCount,
            required: team.required,
          }
        }
      }
      return {
        ...entry,
        statement: event && entry.confirmedAt ? buildStatement(records, entry, event) : null,
        attendance: entry.attendance || [],
        standing,
      }
    })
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
    venues: [...records.venues].sort((a, b) => a.code.localeCompare(b.code)),
    judgeCompetitions: judgeCompetitionsFor(presentedData, records, userId),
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
    const event = data.events.find((item) => item.id === entry.eventId)
    if (event) ensureInvoice(records, entry, event)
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
  if (event.cancelledAt) throw new Error('This event has been cancelled.')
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
  const draft = { eventId: event.id, memberIds: rosterUsers.map((user) => user.id) }
  const blocking = blockingMemberIds(draft, counts)
  if (vacancy && blocking.length) {
    const names = rosterUsers.filter((user) => blocking.includes(user.id)).map((user) => user.name)
    throw new Error(
      `Request declined: ${names.join(', ')} ha${names.length === 1 ? 's' : 've'} reached the limit of ${MAX_CONFIRMED_ENTRIES} confirmed entries.`
    )
  }
  if (vacancy && event.allocation) {
    const { memberSessions } = memberSessionsFrom(data.events, activeEntries)
    if (hasScheduleConflict(draft, event.allocation, memberSessions)) {
      throw new Error('Request declined: a member of this entry is already confirmed in an overlapping session.')
    }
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
  if (status === 'confirmed') ensureInvoice(records, entry, event)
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


// ---- Task 3 helpers (mock mirror of backend/utils/task3Service.js) ----

function auditRecord(records, { category, action, event, entryId = null, actor, now, before, after }) {
  records.audit.push({
    id: `audit-${Date.now()}-${records.audit.length}`,
    category,
    action,
    eventId: event.id,
    eventCode: event.code,
    entryId,
    actorId: actor ? actor.id : null,
    actorName: actor ? actor.name : 'System',
    at: now,
    before: before ?? null,
    after: after ?? null,
  })
}

function ensureInvoice(records, entry, event) {
  let invoice = records.invoices.find((item) => item.entryId === entry.id)
  if (!invoice && entry.confirmedAt) {
    const amounts = invoiceAmounts(event.fee, entry.confirmedAt, event.opening, event.closing)
    invoice = {
      id: `invoice-${entry.id}`,
      entryId: entry.id,
      eventId: event.id,
      eventCode: event.code,
      originalFee: amounts.originalFee,
      discount: amounts.discount,
      charge: amounts.charge,
      confirmedAt: entry.confirmedAt,
      voidedAt: null,
      refundEntitlement: 0,
      refundKind: '',
    }
    records.invoices.push(invoice)
  }
  return invoice
}

function buildStatement(records, entry, event) {
  const invoice = ensureInvoice(records, entry, event)
  if (!invoice) return null
  const payments = records.payments
    .filter((payment) => payment.entryId === entry.id)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
  const installments = records.installments
    .filter((item) => item.entryId === entry.id)
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
  const verifiedAmount = payments
    .filter((payment) => payment.status === 'verified')
    .reduce((total, payment) => total + payment.amount, 0)
  const refundsPaid = installments.reduce((total, item) => total + item.amount, 0)
  const balance = invoice.voidedAt ? 0 : Math.max(0, invoice.charge - verifiedAmount)
  return {
    entryId: entry.id,
    eventCode: entry.eventCode,
    format: entry.format,
    teamName: entry.teamName || '',
    captainId: entry.captainId,
    captainName: entry.captainName,
    roster: entry.roster,
    entryStatus: entry.status,
    originalFee: invoice.originalFee,
    discount: invoice.discount,
    charge: invoice.charge,
    confirmedAt: invoice.confirmedAt,
    verifiedAmount,
    balance,
    settled: !invoice.voidedAt && balance === 0,
    voided: Boolean(invoice.voidedAt),
    refundEntitlement: invoice.refundEntitlement,
    refundKind: invoice.refundKind,
    installments,
    refundsPaid,
    refundDue: Math.max(0, invoice.refundEntitlement - refundsPaid),
    payments,
    pendingPayment: payments.find((payment) => payment.status === 'pending') || null,
  }
}

function closeInvoice(records, entry, event, kind, now) {
  const invoice = ensureInvoice(records, entry, event)
  if (!invoice) return null
  const payments = records.payments.filter((payment) => payment.entryId === entry.id)
  const verifiedAmount = payments
    .filter((payment) => payment.status === 'verified')
    .reduce((total, payment) => total + payment.amount, 0)
  for (const payment of payments) {
    if (payment.status === 'pending') {
      const before = { status: payment.status, reference: payment.reference }
      payment.status = 'voided'
      payment.voidedReason = kind === 'cancellation' ? 'cancellation' : 'withdrawal'
      payment.decidedAt = now
      auditRecord(records, {
        category: 'payment', action: 'payment_voided', event, entryId: entry.id,
        actor: null, now, before, after: { status: 'voided', reason: payment.voidedReason },
      })
    }
  }
  const entitlement = refundEntitlement(kind, verifiedAmount)
  const changed = invoice.refundEntitlement !== entitlement || invoice.refundKind !== kind
  invoice.refundEntitlement = entitlement
  invoice.refundKind = kind
  if (!invoice.voidedAt && verifiedAmount < invoice.charge) invoice.voidedAt = now
  return { invoice, verifiedAmount, entitlement, changed }
}

function findAllocationConflicts(data, records, event, allocation, venue) {
  const conflicts = []
  if (venue.seats < seatsRequired(event)) {
    conflicts.push({
      type: 'venue-capacity',
      eventCode: event.code,
      message: `Venue ${venue.code} has ${venue.seats} seats; ${event.code} needs ${seatsRequired(event)}.`,
    })
  }
  const overlapping = data.events.filter((other) => other.id !== event.id
    && other.allocation && !other.cancelledAt
    && sessionsOverlap(allocation, other.allocation))
  for (const other of overlapping) {
    if (other.allocation.venueId === allocation.venueId) {
      conflicts.push({
        type: 'venue',
        eventCode: other.code,
        message: `Venue ${allocation.venueCode} is already booked by ${other.code} on ${other.allocation.day} ${other.allocation.start}-${other.allocation.end}.`,
      })
    }
    for (const judgeId of event.judgeIds || []) {
      if ((other.judgeIds || []).includes(judgeId)) {
        conflicts.push({
          type: 'judge',
          eventCode: other.code,
          judgeId,
          message: `An assigned judge is already booked for ${other.code} at an overlapping time.`,
        })
      }
    }
  }
  const confirmedHere = records.entries.filter(
    (entry) => entry.eventId === event.id && entry.status === 'confirmed'
  )
  if (confirmedHere.length && overlapping.length) {
    const memberIds = [...new Set(confirmedHere.flatMap((entry) => entry.memberIds))]
    const nameById = new Map()
    for (const entry of confirmedHere) {
      for (const member of entry.roster) nameById.set(member.userId, member.name)
    }
    const seen = new Set()
    for (const otherEntry of records.entries) {
      if (!overlapping.some((other) => other.id === otherEntry.eventId)) continue
      if (otherEntry.status !== 'confirmed') continue
      for (const memberId of otherEntry.memberIds) {
        if (!memberIds.includes(memberId)) continue
        const key = `${memberId}:${otherEntry.eventCode}`
        if (seen.has(key)) continue
        seen.add(key)
        conflicts.push({
          type: 'participant',
          eventCode: otherEntry.eventCode,
          participantId: memberId,
          participantName: nameById.get(memberId) || '',
          message: `${nameById.get(memberId) || 'A confirmed participant'} is already confirmed in ${otherEntry.eventCode} at an overlapping time.`,
        })
      }
    }
  }
  return conflicts
}

function eligibleTeams(data, records, event) {
  return records.entries
    .filter((entry) => entry.eventId === event.id && entry.status === 'confirmed')
    .sort((a, b) => a.sequence - b.sequence)
    .map((entry) => {
      const presentIds = (entry.attendance || [])
        .filter((decision) => decision.present)
        .map((decision) => decision.userId)
      return { entry, ...qualification(entry.memberIds, entry.captainId, presentIds) }
    })
}

function certifiedOverrides(records, eventId) {
  const byEntry = new Map()
  for (const appeal of records.appeals) {
    if (appeal.eventId !== eventId || appeal.status !== 'accepted') continue
    if (!byEntry.has(appeal.entryId)) byEntry.set(appeal.entryId, {})
    byEntry.get(appeal.entryId)[appeal.criterion] = appeal.ruling.certifiedScore
  }
  return byEntry
}

function computeRankings(data, records, event) {
  const teams = eligibleTeams(data, records, event)
  const qualified = teams.filter((team) => team.qualified)
  const overrides = certifiedOverrides(records, event.id)
  const ready = qualified.map((team) => ({
    team,
    submissions: records.evaluations
      .filter((item) => item.entryId === team.entry.id && item.submissions.length)
      .map((item) => item.submissions[item.submissions.length - 1]),
  }))
  const complete = ready.filter((item) => item.submissions.length >= 3)
  const rankings = rankTeams(complete.map(({ team, submissions }) => ({
    entryId: team.entry.id,
    teamName: team.entry.teamName,
    captainId: team.entry.captainId,
    memberIds: team.entry.memberIds,
    sequence: team.entry.sequence,
    averages: criterionAverages(submissions, overrides.get(team.entry.id) || {}),
  })))
  return { teams, qualified, ready, rankings }
}

function latestPublication(records, eventId) {
  const versions = records.publications.filter((item) => item.eventId === eventId)
  return versions.length ? versions[versions.length - 1] : null
}

function publishRanking(data, records, event, rankings, actor, now) {
  const latest = latestPublication(records, event.id)
  const publication = {
    id: `publication-${event.id}-${latest ? latest.version + 1 : 1}`,
    eventId: event.id,
    eventCode: event.code,
    version: latest ? latest.version + 1 : 1,
    publishedAt: now,
    publishedById: actor.id,
    rankings,
  }
  records.publications.push(publication)
  if (!event.firstResultsPublishedAt) event.firstResultsPublishedAt = now
  return publication
}

function judgeCompetitionsFor(data, records, userId) {
  const user = data.users.find((item) => item.id === userId)
  if (!user || user.role !== 'Judge') return []
  return data.events
    .filter((event) => (event.judgeIds || []).includes(userId) && !event.cancelledAt)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((event) => {
      const eligible = event.attendanceFinalAt
        ? eligibleTeams(data, records, event).filter((team) => team.qualified)
        : []
      return {
        eventCode: event.code,
        title: event.title,
        allocation: event.allocation || null,
        attendanceFinal: Boolean(event.attendanceFinalAt),
        resultsPublished: Boolean(event.firstResultsPublishedAt),
        eligibleTeams: eligible.map((team) => {
          const evaluation = records.evaluations.find(
            (item) => item.entryId === team.entry.id && item.judgeId === userId
          )
          const current = evaluation?.submissions?.length
            ? evaluation.submissions[evaluation.submissions.length - 1]
            : null
          return {
            entryId: team.entry.id,
            teamName: team.entry.teamName,
            captainName: team.entry.captainName,
            roster: team.entry.roster.map((member) => member.name),
            draftScores: evaluation?.draftScores || null,
            submittedScores: current ? current.scores : null,
            submittedAt: current ? current.submittedAt : null,
            submissionVersions: evaluation?.submissions?.length || 0,
          }
        }),
        progress: {
          eligible: eligible.length,
          submitted: eligible.filter((team) => records.evaluations.some(
            (item) => item.entryId === team.entry.id && item.judgeId === userId && item.submissions.length
          )).length,
        },
      }
    })
}

function validScores(scores, requireAll) {
  if (!scores || typeof scores !== 'object') return null
  const cleaned = {}
  for (const criterion of CRITERIA) {
    const value = scores[criterion]
    if (value === null || value === undefined || value === '') {
      if (requireAll) return null
      cleaned[criterion] = null
    } else if (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 100) {
      cleaned[criterion] = Number(value)
    } else {
      return null
    }
  }
  return cleaned
}

function normalizeReference(reference) {
  return String(reference || '').trim().toLocaleLowerCase()
}


function attendanceView(data, records, event) {
  const entries = records.entries
    .filter((entry) => entry.eventId === event.id && entry.status === 'confirmed')
    .sort((a, b) => a.sequence - b.sequence)
  return {
    eventCode: event.code,
    format: event.format,
    allocation: event.allocation || null,
    attendanceOpenedAt: event.attendanceOpenedAt || null,
    attendanceFinalAt: event.attendanceFinalAt || null,
    entries: entries.map((entry) => {
      const statement = buildStatement(records, entry, event)
      const decisions = new Map((entry.attendance || []).map((item) => [item.userId, item.present]))
      return {
        entryId: entry.id,
        teamName: entry.teamName || '',
        captainId: entry.captainId,
        captainName: entry.captainName,
        settled: statement ? statement.settled : false,
        balance: statement ? statement.balance : 0,
        members: entry.roster.map((member) => ({
          userId: member.userId,
          name: member.name,
          present: decisions.has(member.userId) ? decisions.get(member.userId) : null,
        })),
      }
    }),
  }
}

function judgeEventFor(data, user, eventCode) {
  const event = data.events.find((item) => item.code === eventCode)
  if (!event) throw new Error('Competition not found.')
  if (!(event.judgeIds || []).includes(user.id)) {
    throw new Error('Judges may access only their assigned competitions.')
  }
  return event
}

function evaluationTargetFor(data, records, event, entryId) {
  if (event.cancelledAt) throw new Error('This event has been cancelled.')
  if (!event.attendanceFinalAt) throw new Error('Evaluations open after attendance is final.')
  if (event.firstResultsPublishedAt) {
    throw new Error('Results are published; evaluations are locked.')
  }
  const team = eligibleTeams(data, records, event).find((item) => item.entry.id === entryId)
  if (!team || !team.qualified) {
    throw new Error('Scores may be submitted only for eligible teams.')
  }
  return team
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
    base.records = withRecordDefaults(base.records)
    delete base.registrations
    return present(base, this.loadSession())
  },

  persistState(data) {
    const rest = { ...data }
    for (const key of ['teams', 'invitationsReceived', 'invitationsSent', 'entries', 'notices', 'unreadCount', 'allowance', 'venues', 'judgeCompetitions']) {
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
    const user = { ...values, id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, email, role: 'Participant', name: values.name.trim(), university: values.university.trim() }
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
    const event = { ...values, id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, code: values.code.trim(), title: values.title.trim(), description: values.description.trim(), capacity: Number(values.capacity), fee: Number(values.fee), ownerId: user.id, published: false }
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
    if (original.cancelledAt) throw new Error('A cancelled event cannot be edited or reopened.')
    const updated = { ...original, ...values, code: original.code, title: values.title.trim(), description: values.description.trim(), capacity: Number(values.capacity), fee: Number(values.fee) }
    const error = validateEvent(updated, data.festival, data.events, eventId)
    if (error) throw new Error(error)
    if (original.allocation) {
      const venue = recordsOf(data).venues.find((item) => item.id === original.allocation.venueId)
      if (venue && seatsRequired(updated) > venue.seats) {
        throw new Error(`This change would break the existing allocation: ${venue.code} has ${venue.seats} seats and the event would need ${seatsRequired(updated)}.`)
      }
    }
    return present({ ...data, events: data.events.map((item) => item.id === eventId ? updated : item) }, user.id)
  },

  async setEventPublication(data, user, eventId, published) {
    const event = data.events.find((item) => item.id === eventId)
    if (!user || !event || user.role !== 'Organizer' || event.ownerId !== user.id) throw new Error('Only the event owner can publish or unpublish this record.')
    if (event.cancelledAt) throw new Error('A cancelled event cannot be reopened.')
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
    const created = { ...values, id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: values.name.trim(), email, university: values.university.trim(), division: '' }
    return present({ ...data, users: [...data.users, created] }, user.id)
  },

  async formTeam(data, user, eventCode, name) {
    requireRole(user, 'Participant', 'Sign in as a participant to form a team.')
    if (!name.trim()) throw new Error('A team name is required.')
    const event = data.events.find(
      (item) => item.code === String(eventCode).trim().toUpperCase() && item.published && item.format === 'Competition'
    )
    if (!event) throw new Error('Published competition not found.')
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
    if (eventState(event, data.festival.clock) !== 'Open') {
      throw new Error('Teams may be formed only while registration for this competition is open.')
    }
    const records = cloneRecords(data)
    if (records.teams.some((team) => team.eventId === event.id && team.memberIds.includes(user.id))) {
      throw new Error(`You already belong to a team in ${event.code}.`)
    }
    const now = festivalTime(data.festival.clock)
    records.teams.push({
      id: `team-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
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
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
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
    const wasConfirmed = entry.status === 'confirmed'
    const kind = isOwner && !isEntrantOrCaptain ? 'organizer' : 'voluntary'
    entry.status = 'withdrawn'
    entry.withdrawnAt = now
    entry.withdrawalReason = trimmedReason
    if (wasConfirmed) {
      const closed = closeInvoice(records, entry, event, kind, now)
      if (closed) {
        auditRecord(records, {
          category: 'payment', action: 'refund_entitlement', event, entryId: entry.id,
          actor: user, now, before: null,
          after: { kind, entitlement: closed.entitlement, verifiedAmount: closed.verifiedAmount },
        })
      }
    }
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
  async createVenue(data, user, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const code = String(values.code || '').trim().toUpperCase()
    const name = String(values.name || '').trim()
    const seats = Number(values.seats)
    if (!code) throw new Error('A venue code is required.')
    if (!name) throw new Error('A venue name is required.')
    if (!Number.isInteger(seats) || seats < 1) throw new Error('Seat count must be a positive whole number.')
    const records = cloneRecords(data)
    if (records.venues.some((venue) => venue.code === code)) {
      throw new Error(`Venue code ${code} is already in use.`)
    }
    records.venues.push({ id: `venue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, code, name, seats })
    return present({ ...data, records }, user.id)
  },

  async updateVenue(data, user, venueId, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const code = String(values.code || '').trim().toUpperCase()
    const name = String(values.name || '').trim()
    const seats = Number(values.seats)
    if (!code) throw new Error('A venue code is required.')
    if (!name) throw new Error('A venue name is required.')
    if (!Number.isInteger(seats) || seats < 1) throw new Error('Seat count must be a positive whole number.')
    const records = cloneRecords(data)
    const venue = records.venues.find((item) => item.id === venueId)
    if (!venue) throw new Error('Venue not found.')
    if (records.venues.some((item) => item.code === code && item.id !== venueId)) {
      throw new Error(`Venue code ${code} is already in use.`)
    }
    if (seats < venue.seats) {
      const broken = data.events.find((event) => event.allocation?.venueId === venueId
        && !event.cancelledAt && seatsRequired(event) > seats)
      if (broken) {
        throw new Error(`Seat reduction would break the existing allocation of ${broken.code}, which needs ${seatsRequired(broken)} seats.`)
      }
    }
    venue.code = code
    venue.name = name
    venue.seats = seats
    const events = data.events.map((event) => event.allocation?.venueId === venueId
      ? { ...event, allocation: { ...event.allocation, venueCode: code } }
      : event)
    return present({ ...data, events, records }, user.id)
  },

  async loadProgram(data) {
    const records = recordsOf(data)
    const presented = data.events
      .filter((event) => event.published)
      .map((event) => ({
        id: event.id,
        code: event.code,
        title: event.title,
        format: event.format,
        fee: event.fee,
        capacity: event.capacity,
        ...eventStats(event, records.entries),
        state: eventState(event, data.festival.clock),
        allocation: event.allocation || null,
        allocationVersion: event.allocationVersion || 0,
        cancelledAt: event.cancelledAt || null,
      }))
    return {
      days: festivalDays(data.festival.firstDate),
      clock: data.festival.clock,
      sessions: presented
        .filter((event) => event.allocation && !event.cancelledAt)
        .sort((a, b) => a.allocation.day.localeCompare(b.allocation.day)
          || a.allocation.start.localeCompare(b.allocation.start)
          || a.code.localeCompare(b.code)),
      unscheduled: presented.filter((event) => !event.allocation && !event.cancelledAt),
      cancelled: presented.filter((event) => event.cancelledAt),
    }
  },

  async loadAllocation(data, user, eventCode) {
    const event = data.events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may inspect only their own events.')
    return {
      eventCode: event.code,
      allocation: event.allocation || null,
      allocationVersion: event.allocationVersion || 0,
      judgeIds: event.judgeIds || [],
      attendanceOpenedAt: event.attendanceOpenedAt || null,
      attendanceFinalAt: event.attendanceFinalAt || null,
      cancelledAt: event.cancelledAt || null,
    }
  },

  async allocateEvent(data, user, eventCode, values) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may manage only their own events.')
    if (!event.published) throw new Error('Only a published event can be allocated.')
    if (event.cancelledAt) throw new Error('A cancelled event cannot be scheduled.')
    if (event.attendanceOpenedAt) throw new Error('Attendance has opened; the venue and session are fixed.')
    const venue = records.venues.find(
      (item) => item.code === String(values.venueCode || '').trim().toUpperCase()
    )
    if (!venue) throw new Error('Venue not found.')
    if (!festivalDays(data.festival.firstDate).includes(values.day)) {
      throw new Error('Choose one of the three festival days.')
    }
    const sessionError = validateSession(values.start, values.end)
    if (sessionError) throw new Error(sessionError)
    const requested = {
      venueId: venue.id, venueCode: venue.code,
      day: values.day, start: values.start, end: values.end,
    }
    const current = event.allocation || null
    if (current && current.venueId === venue.id && current.day === values.day
      && current.start === values.start && current.end === values.end) {
      return { data: present({ ...data, events, records }, user.id), allocation: current, allocationVersion: event.allocationVersion || 0 }
    }
    if (Number(values.version) !== (event.allocationVersion || 0)) {
      const error = new Error('This allocation is based on an obsolete version of the session. Retrieve the current allocation and try again.')
      error.currentAllocation = current
      error.allocationVersion = event.allocationVersion || 0
      throw error
    }
    const conflicts = findAllocationConflicts({ ...data, events }, records, event, requested, venue)
    if (conflicts.length) {
      const error = new Error('The requested allocation conflicts with existing commitments. The original program is unchanged.')
      error.conflicts = conflicts
      error.currentAllocation = current
      error.allocationVersion = event.allocationVersion || 0
      throw error
    }
    const firstAllocation = !event.allocation
    const before = current
    event.allocation = requested
    event.allocationVersion = (event.allocationVersion || 0) + 1
    const now = festivalTime(data.festival.clock)
    auditRecord(records, {
      category: 'allocation', action: firstAllocation ? 'allocated' : 'moved',
      event, actor: user, now, before, after: requested,
    })
    for (const entry of records.entries) {
      if (entry.eventId !== event.id || entry.status !== 'confirmed') continue
      notify(records, entryNotices(
        entry,
        firstAllocation ? 'event_scheduled' : 'event_moved',
        firstAllocation
          ? `${event.code} is scheduled at ${venue.code} on ${values.day}, ${values.start}-${values.end}.`
          : `${event.code} has moved to ${venue.code} on ${values.day}, ${values.start}-${values.end}.`,
        now
      ))
    }
    applySettlement({ ...data, events }, records, now)
    return {
      data: present({ ...data, events, records }, user.id),
      allocation: requested,
      allocationVersion: event.allocationVersion,
    }
  },

  async loadJudges(data) {
    return {
      judges: data.users
        .filter((item) => item.role === 'Judge')
        .map((judge) => ({ id: judge.id, name: judge.name, email: judge.email })),
    }
  },

  async assignJudges(data, user, eventCode, judgeIds) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may manage only their own events.')
    if (event.format !== 'Competition') throw new Error('Only competitions require judges.')
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
    if (!event.allocation) throw new Error('Schedule the competition before assigning its judges.')
    if (!Array.isArray(judgeIds) || judgeIds.length !== 3 || new Set(judgeIds).size !== 3) {
      throw new Error('Select three distinct judges.')
    }
    const judges = data.users.filter((item) => judgeIds.includes(item.id) && item.role === 'Judge')
    if (judges.length !== 3) throw new Error('Every selected judge must hold a judge account.')
    const submitted = records.evaluations.some(
      (item) => item.eventId === event.id && item.submissions.length
    )
    const current = event.judgeIds || []
    const same = current.length === 3 && judgeIds.every((id) => current.includes(id))
    if (submitted && !same) {
      throw new Error('Judge assignments are fixed once the first evaluation is submitted.')
    }
    if (!same) {
      const clash = events.find((other) => other.id !== event.id && other.allocation
        && !other.cancelledAt
        && (other.judgeIds || []).some((id) => judgeIds.includes(id))
        && sessionsOverlap(event.allocation, other.allocation))
      if (clash) {
        const error = new Error(`An assigned judge is already booked for ${clash.code} at an overlapping time.`)
        error.conflicts = [{ type: 'judge', eventCode: clash.code }]
        throw error
      }
      event.judgeIds = [...judgeIds]
    }
    return present({ ...data, events, records }, user.id)
  },

  async loadAttendance(data, user, eventCode) {
    const event = data.events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may inspect only their own events.')
    return attendanceView(data, recordsOf(data), event)
  },

  async openAttendance(data, user, eventCode) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may manage only their own events.')
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
    if (!event.allocation) throw new Error('Attendance can open only for a scheduled event.')
    if (data.festival.clock < event.closing) {
      throw new Error('Attendance opens after registration closes.')
    }
    if (!event.attendanceOpenedAt) {
      event.attendanceOpenedAt = festivalTime(data.festival.clock)
      for (const entry of records.entries) {
        if (entry.eventId === event.id && entry.status === 'confirmed') {
          entry.attendance = entry.roster.map((member) => ({ userId: member.userId, present: null }))
        }
      }
    }
    return {
      data: present({ ...data, events, records }, user.id),
      attendance: attendanceView({ ...data, events }, records, event),
    }
  },

  async saveAttendance(data, user, eventCode, decisions) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may manage only their own events.')
    if (!event.attendanceOpenedAt) throw new Error('Attendance has not opened for this event.')
    if (event.attendanceFinalAt) throw new Error('Final attendance cannot be revised.')
    for (const decision of decisions || []) {
      const entry = records.entries.find(
        (item) => item.id === decision.entryId && item.eventId === event.id && item.status === 'confirmed'
      )
      if (!entry) throw new Error('Attendance decisions must belong to confirmed entries of this event.')
      const record = (entry.attendance || []).find((item) => item.userId === decision.userId)
      if (!record) throw new Error('Attendance decisions must belong to the confirmed roster.')
      if (decision.present === true) {
        const statement = buildStatement(records, entry, event)
        if (!statement || !statement.settled) {
          throw new Error('Only members of fully settled entries may be marked present.')
        }
      }
      record.present = decision.present === true
    }
    return {
      data: present({ ...data, events, records }, user.id),
      attendance: attendanceView({ ...data, events }, records, event),
    }
  },

  async finaliseAttendance(data, user, eventCode) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.ownerId !== user.id) throw new Error('Organizers may manage only their own events.')
    if (!event.attendanceOpenedAt) throw new Error('Attendance has not opened for this event.')
    if (!event.attendanceFinalAt) {
      const undecided = records.entries
        .filter((entry) => entry.eventId === event.id && entry.status === 'confirmed')
        .some((entry) => (entry.attendance || []).length !== entry.roster.length
          || (entry.attendance || []).some((decision) => decision.present === null || decision.present === undefined))
      if (undecided) {
        throw new Error('Every confirmed member must receive a present or absent decision before attendance becomes final.')
      }
      event.attendanceFinalAt = festivalTime(data.festival.clock)
    }
    return {
      data: present({ ...data, events, records }, user.id),
      attendance: attendanceView({ ...data, events }, records, event),
    }
  },

  async submitPayment(data, user, entryId, reference) {
    requireRole(user, 'Participant', 'Sign in as a participant to submit payment.')
    const trimmed = String(reference || '').trim()
    if (!trimmed) throw new Error('A payment reference is required.')
    const normalized = normalizeReference(trimmed)
    const records = cloneRecords(data)
    const entry = records.entries.find((item) => item.id === entryId)
    if (!entry) throw new Error('Entry not found.')
    if (entry.captainId !== user.id) {
      throw new Error('Only the workshop entrant or the captain recorded at confirmation may submit payment.')
    }
    const existing = records.payments.find((item) => item.referenceNormalized === normalized)
    if (existing) {
      if (existing.entryId === entry.id && existing.payerId === user.id
        && existing.status !== 'rejected' && existing.status !== 'voided') {
        return present({ ...data, records }, user.id)
      }
      throw new Error('That payment reference has already been used. A replacement requires a fresh reference.')
    }
    if (entry.status !== 'confirmed') {
      throw new Error('Payment can be submitted only for a confirmed entry.')
    }
    const event = data.events.find((item) => item.id === entry.eventId)
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
    const invoice = ensureInvoice(records, entry, event)
    const statement = buildStatement(records, entry, event)
    if (statement.settled || statement.balance <= 0) {
      throw new Error('This invoice is settled and cannot accept further payments.')
    }
    if (statement.pendingPayment) {
      throw new Error('A payment submission is already pending for this entry.')
    }
    const now = festivalTime(data.festival.clock)
    records.payments.push({
      id: `payment-${Date.now()}-${records.payments.length}`,
      entryId: entry.id,
      invoiceId: invoice.id,
      eventId: event.id,
      eventCode: event.code,
      payerId: user.id,
      payerName: user.name,
      reference: trimmed,
      referenceNormalized: normalized,
      amount: statement.balance,
      status: 'pending',
      submittedAt: now,
      decidedAt: null,
      rejectionReason: '',
      voidedReason: '',
    })
    auditRecord(records, {
      category: 'payment', action: 'payment_submitted', event, entryId: entry.id,
      actor: user, now,
      before: { balance: statement.balance },
      after: { status: 'pending', reference: trimmed, amount: statement.balance },
    })
    return present({ ...data, records }, user.id)
  },

  async loadPayments(data, user, filters = {}) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = recordsOf(data)
    return {
      payments: records.payments
        .filter((payment) => !filters.status || payment.status === filters.status)
        .filter((payment) => !filters.eventCode || payment.eventCode === filters.eventCode)
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        .map((payment) => {
          const event = data.events.find((item) => item.id === payment.eventId)
          return {
            ...payment,
            eventCancelledAt: event?.cancelledAt || null,
            verifiedBeforeCancellation: Boolean(event?.cancelledAt && payment.status === 'verified'
              && payment.decidedAt && payment.decidedAt < event.cancelledAt),
            pendingAtCancellation: payment.voidedReason === 'cancellation',
          }
        }),
    }
  },

  async decidePayment(data, user, paymentId, decision, reason = '') {
    requireRole(user, 'Admin', 'Administrator access is required.')
    if (decision === 'rejected' && !String(reason).trim()) {
      throw new Error('A reason is required to reject a payment.')
    }
    const records = cloneRecords(data)
    const payment = records.payments.find((item) => item.id === paymentId)
    if (!payment) throw new Error('Payment not found.')
    if (payment.status === decision) return present({ ...data, records }, user.id)
    if (payment.status !== 'pending') throw new Error(`This payment is already ${payment.status}.`)
    const now = festivalTime(data.festival.clock)
    const before = { status: payment.status, reference: payment.reference, amount: payment.amount }
    payment.status = decision
    payment.decidedAt = now
    payment.decidedById = user.id
    if (decision === 'rejected') payment.rejectionReason = String(reason).trim()
    const event = data.events.find((item) => item.id === payment.eventId)
    auditRecord(records, {
      category: 'payment',
      action: decision === 'verified' ? 'payment_verified' : 'payment_rejected',
      event, entryId: payment.entryId, actor: user, now, before,
      after: { status: decision, reference: payment.reference, amount: payment.amount, reason: String(reason).trim() },
    })
    return present({ ...data, records }, user.id)
  },

  async payRefundInstallment(data, user, entryId, transactionId, amount) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const trimmed = String(transactionId || '').trim()
    if (!trimmed) throw new Error('A transaction ID is required.')
    if (!Number.isInteger(Number(amount)) || Number(amount) < 1) {
      throw new Error('Installment amount must be a positive whole number of rupees.')
    }
    const normalized = normalizeReference(trimmed)
    const records = cloneRecords(data)
    const entry = records.entries.find((item) => item.id === entryId)
    if (!entry) throw new Error('Entry not found.')
    const existing = records.installments.find((item) => item.transactionNormalized === normalized)
    if (existing) {
      if (existing.entryId === entry.id && existing.amount === Number(amount)) {
        return present({ ...data, records }, user.id)
      }
      throw new Error('That transaction ID has already been used for a different operation.')
    }
    const event = data.events.find((item) => item.id === entry.eventId)
    const statement = buildStatement(records, entry, event)
    if (!statement || statement.refundDue <= 0) {
      throw new Error('No refund is outstanding for this entry.')
    }
    if (Number(amount) > statement.refundDue) {
      throw new Error(`An installment may not exceed the unpaid entitlement of PKR ${statement.refundDue}.`)
    }
    const invoice = ensureInvoice(records, entry, event)
    const verified = records.payments.find(
      (item) => item.entryId === entry.id && item.status === 'verified'
    )
    const now = festivalTime(data.festival.clock)
    records.installments.push({
      id: `installment-${Date.now()}-${records.installments.length}`,
      entryId: entry.id,
      invoiceId: invoice.id,
      eventId: event.id,
      eventCode: event.code,
      payerId: verified ? verified.payerId : null,
      transactionId: trimmed,
      transactionNormalized: normalized,
      amount: Number(amount),
      paidAt: now,
      paidById: user.id,
    })
    auditRecord(records, {
      category: 'payment', action: 'refund_installment', event, entryId: entry.id,
      actor: user, now,
      before: { refundDue: statement.refundDue },
      after: { transactionId: trimmed, amount: Number(amount), refundDue: statement.refundDue - Number(amount) },
    })
    return present({ ...data, records }, user.id)
  },

  async statementLookup(data, user, query) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = recordsOf(data)
    let entry = null
    if (query.reference) {
      const payment = records.payments.find(
        (item) => item.referenceNormalized === normalizeReference(query.reference)
      )
      if (!payment) throw new Error('No payment uses that reference.')
      entry = records.entries.find((item) => item.id === payment.entryId)
    } else if (query.entryId) {
      entry = records.entries.find((item) => item.id === query.entryId)
      if (!entry) throw new Error('Entry not found.')
    } else {
      throw new Error('Provide an entry ID or a payment reference.')
    }
    const event = data.events.find((item) => item.id === entry.eventId)
    const statement = buildStatement(records, entry, event)
    if (!statement) throw new Error('This entry has no invoice.')
    return { statement }
  },

  async financialReport(data, user, filters = {}) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = recordsOf(data)
    const events = data.events
      .filter((event) => !filters.organizerId || event.ownerId === filters.organizerId)
      .filter((event) => !filters.eventCode || event.code === filters.eventCode)
    const eventIds = events.map((event) => event.id)
    const entries = records.entries.filter((entry) => eventIds.includes(entry.eventId))
    const countsByStatus = { confirmed: 0, waiting: 0, withdrawn: 0, expired: 0 }
    for (const entry of entries) {
      if (countsByStatus[entry.status] !== undefined) countsByStatus[entry.status] += 1
    }
    const verifiedReceipts = records.payments
      .filter((payment) => eventIds.includes(payment.eventId) && payment.status === 'verified')
      .reduce((total, payment) => total + payment.amount, 0)
    const installments = records.installments.filter((item) => eventIds.includes(item.eventId))
    const refundsPaid = installments.reduce((total, item) => total + item.amount, 0)
    const paidByEntry = new Map()
    for (const item of installments) {
      paidByEntry.set(item.entryId, (paidByEntry.get(item.entryId) || 0) + item.amount)
    }
    const refundsOutstanding = records.invoices
      .filter((invoice) => eventIds.includes(invoice.eventId))
      .reduce((total, invoice) => total
        + Math.max(0, invoice.refundEntitlement - (paidByEntry.get(invoice.entryId) || 0)), 0)
    return {
      organizerId: filters.organizerId || '',
      eventCode: filters.eventCode || '',
      eventCount: events.length,
      countsByStatus,
      verifiedReceipts,
      refundsPaid,
      refundsOutstanding,
      netCashRetained: verifiedReceipts - refundsPaid,
    }
  },

  async cancelEvent(data, user, eventCode) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Event not found.')
    if (event.cancelledAt) return present({ ...data, events, records }, user.id)
    if (!event.published) throw new Error('Only a published event can be cancelled.')
    if (event.attendanceOpenedAt) {
      throw new Error('An event cannot be cancelled once attendance has opened.')
    }
    const now = festivalTime(data.festival.clock)
    const before = {
      allocation: event.allocation
        ? {
          venueCode: event.allocation.venueCode,
          day: event.allocation.day,
          start: event.allocation.start,
          end: event.allocation.end,
        }
        : null,
      judgeIds: [...(event.judgeIds || [])],
    }
    event.cancelledAt = now
    event.cancelledById = user.id
    event.allocation = null
    event.judgeIds = []
    for (const invitation of records.invitations) {
      if (invitation.eventId === event.id && invitation.status === 'pending') {
        invitation.status = 'expired'
        invitation.resolvedAt = now
      }
    }
    const notified = new Set()
    for (const entry of records.entries) {
      if (entry.eventId !== event.id) continue
      const wasActive = ['confirmed', 'waiting'].includes(entry.status)
      const wasConfirmed = entry.status === 'confirmed'
      if (wasActive) {
        entry.status = 'withdrawn'
        entry.withdrawnAt = now
        entry.withdrawnById = user.id
        entry.withdrawalReason = 'Event cancelled'
        const team = records.teams.find((item) => item.id === entry.teamId)
        if (team && team.activeEntryId === entry.id) {
          team.locked = false
          team.activeEntryId = null
        }
      }
      let refundChanged = false
      if (entry.confirmedAt) {
        const closed = closeInvoice(records, entry, event, 'cancellation', now)
        refundChanged = Boolean(closed && closed.changed && closed.verifiedAmount > 0)
      }
      if (wasActive || refundChanged) {
        notify(records, entryNotices(
          entry,
          'event_cancelled',
          wasActive
            ? `${event.code} has been cancelled; the entry for ${entry.format === 'Competition' ? `team ${entry.teamName}` : 'your place'} is withdrawn${wasConfirmed ? ' and any verified payment is fully refundable' : ''}.`
            : `${event.code} has been cancelled; your refund entitlement is now the full verified amount.`,
          now
        ))
        for (const member of entry.roster) notified.add(member.userId)
      }
    }
    auditRecord(records, {
      category: 'cancellation', action: 'event_cancelled', event,
      actor: user, now, before,
      after: { cancelledAt: now, notifiedEntrants: notified.size },
    })
    applySettlement({ ...data, events }, records, now)
    return present({ ...data, events, records }, user.id)
  },

  async auditTrace(data, user, filters = {}) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = recordsOf(data)
    return {
      records: records.audit
        .filter((record) => !filters.eventCode || record.eventCode === filters.eventCode)
        .filter((record) => !filters.category || record.category === filters.category)
        .sort((a, b) => a.at.localeCompare(b.at)),
    }
  },

  async saveDraft(data, user, eventCode, entryId, scores) {
    requireRole(user, 'Judge', 'Judge access is required.')
    const cleaned = validScores(scores, false)
    if (!cleaned) throw new Error('Draft scores must be whole numbers from 0 through 100.')
    const records = cloneRecords(data)
    const event = judgeEventFor(data, user, eventCode)
    evaluationTargetFor(data, records, event, entryId)
    let evaluation = records.evaluations.find(
      (item) => item.entryId === entryId && item.judgeId === user.id
    )
    if (!evaluation) {
      evaluation = {
        id: `evaluation-${entryId}-${user.id}`,
        eventId: event.id, eventCode: event.code, entryId, judgeId: user.id,
        draftScores: null, draftUpdatedAt: null, submissions: [],
      }
      records.evaluations.push(evaluation)
    }
    evaluation.draftScores = cleaned
    evaluation.draftUpdatedAt = festivalTime(data.festival.clock)
    return present({ ...data, records }, user.id)
  },

  async submitEvaluation(data, user, eventCode, entryId, scores) {
    requireRole(user, 'Judge', 'Judge access is required.')
    const cleaned = validScores(scores, true)
    if (!cleaned) {
      throw new Error('A submission requires whole scores from 0 through 100 for Design, Execution and Impact.')
    }
    const records = cloneRecords(data)
    const event = judgeEventFor(data, user, eventCode)
    evaluationTargetFor(data, records, event, entryId)
    let evaluation = records.evaluations.find(
      (item) => item.entryId === entryId && item.judgeId === user.id
    )
    if (!evaluation) {
      evaluation = {
        id: `evaluation-${entryId}-${user.id}`,
        eventId: event.id, eventCode: event.code, entryId, judgeId: user.id,
        draftScores: null, draftUpdatedAt: null, submissions: [],
      }
      records.evaluations.push(evaluation)
    }
    const current = evaluation.submissions[evaluation.submissions.length - 1]
    if (!current || !CRITERIA.every((criterion) => current.scores[criterion] === cleaned[criterion])) {
      evaluation.submissions.push({
        scores: cleaned,
        submittedAt: festivalTime(data.festival.clock),
      })
    }
    return present({ ...data, records }, user.id)
  },

  async publishResults(data, user, eventCode) {
    requireRole(user, 'Organizer', 'Organizer access is required.')
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const event = events.find((item) => item.code === eventCode)
    if (!event) throw new Error('Competition not found.')
    if (event.ownerId !== user.id) throw new Error('Only the event owner may publish results.')
    if (event.format !== 'Competition') throw new Error('Only competitions publish ranked results.')
    if (event.cancelledAt) throw new Error('This event has been cancelled.')
    const latest = latestPublication(records, event.id)
    if (latest) {
      return { data: present({ ...data, events, records }, user.id), publication: latest }
    }
    if (!event.attendanceFinalAt) {
      throw new Error('Results can be published after attendance is final.')
    }
    const { qualified, ready, rankings } = computeRankings({ ...data, events }, records, event)
    if (!qualified.length) {
      throw new Error('At least one team must qualify before results can be published.')
    }
    if (ready.some((item) => item.submissions.length < 3)) {
      throw new Error('Every eligible team needs three submitted evaluations before publication.')
    }
    const now = festivalTime(data.festival.clock)
    const publication = publishRanking({ ...data, events }, records, event, rankings, user, now)
    const memberIds = [...new Set(qualified.flatMap((team) => team.entry.memberIds))]
    notify(records, memberIds.map((recipientId) => ({
      recipientId,
      type: 'results_published',
      eventCode: event.code,
      teamId: null,
      teamName: '',
      entryId: null,
      message: `Results for ${event.code} have been published.`,
      reason: '',
      createdAt: now,
    })))
    return { data: present({ ...data, events, records }, user.id), publication }
  },

  async loadResults(data, eventCode, version) {
    const records = recordsOf(data)
    const event = data.events.find(
      (item) => item.code === eventCode && item.format === 'Competition' && item.published
    )
    if (!event) throw new Error('Competition not found.')
    const publications = records.publications
      .filter((item) => item.eventId === event.id)
      .sort((a, b) => a.version - b.version)
    const selected = publications.find((item) => item.version === Number(version))
      || publications[publications.length - 1]
      || null
    return {
      eventCode: event.code,
      title: event.title,
      versions: publications.map((item) => ({
        version: item.version,
        publishedAt: item.publishedAt,
      })),
      publication: selected,
    }
  },

  async submitAppeal(data, user, eventCode, criterion, grounds) {
    requireRole(user, 'Participant', 'Sign in as a participant to appeal.')
    if (!CRITERIA.includes(criterion)) throw new Error('Choose one criterion to challenge.')
    if (!String(grounds || '').trim()) throw new Error('Written grounds are required.')
    const records = cloneRecords(data)
    const event = data.events.find((item) => item.code === eventCode && item.format === 'Competition')
    if (!event) throw new Error('Competition not found.')
    if (!event.firstResultsPublishedAt) {
      throw new Error('Appeals open at first publication of results.')
    }
    const now = festivalTime(data.festival.clock)
    const closesAt = new Date(event.firstResultsPublishedAt).getTime() + 18 * 60 * 60 * 1000
    if (new Date(now).getTime() >= closesAt) throw new Error('The appeal window has closed.')
    const latest = latestPublication(records, event.id)
    const row = latest?.rankings.find((item) => item.captainId === user.id)
    if (!row) throw new Error('Only the recorded captain of a ranked team may appeal.')
    const existing = records.appeals.find((item) => item.entryId === row.entryId)
    if (existing) {
      if (existing.criterion === criterion && existing.grounds === String(grounds).trim()) {
        return present({ ...data, records }, user.id)
      }
      throw new Error('A team may challenge one criterion once per competition.')
    }
    records.appeals.push({
      id: `appeal-${Date.now()}-${records.appeals.length}`,
      eventId: event.id,
      eventCode: event.code,
      entryId: row.entryId,
      teamName: row.teamName,
      captainId: user.id,
      criterion,
      grounds: String(grounds).trim(),
      submittedAt: now,
      status: 'pending',
      ruling: null,
    })
    auditRecord(records, {
      category: 'ruling', action: 'appeal_submitted', event, entryId: row.entryId,
      actor: user, now, before: null,
      after: { criterion, grounds: String(grounds).trim(), rankingVersion: latest.version },
    })
    return present({ ...data, records }, user.id)
  },

  async loadAppeals(data, user, filters = {}) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const records = recordsOf(data)
    return {
      appeals: records.appeals
        .filter((appeal) => !filters.eventCode || appeal.eventCode === filters.eventCode)
        .filter((appeal) => !filters.status || appeal.status === filters.status)
        .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
        .map((appeal) => {
          const latest = latestPublication(records, appeal.eventId)
          const row = latest?.rankings.find((item) => item.entryId === appeal.entryId)
          return {
            ...appeal,
            currentRankingVersion: latest ? latest.version : null,
            currentRank: row ? row.rank : null,
            currentAverages: row ? row.averages : null,
            currentTotal: row ? row.total : null,
          }
        }),
    }
  },

  async ruleAppeal(data, user, appealId, values) {
    requireRole(user, 'Admin', 'Administrator access is required.')
    const { decision, reasons, certifiedScore, rankingVersionReviewed } = values
    if (!['accepted', 'rejected'].includes(decision)) {
      throw new Error('Decision must be accepted or rejected.')
    }
    if (!String(reasons || '').trim()) throw new Error('Reasons are required for a ruling.')
    if (decision === 'accepted'
      && (!Number.isInteger(Number(certifiedScore)) || Number(certifiedScore) < 0 || Number(certifiedScore) > 100)) {
      throw new Error('Acceptance requires a certified whole score from 0 through 100.')
    }
    const records = cloneRecords(data)
    const events = structuredClone(data.events)
    const appeal = records.appeals.find((item) => item.id === appealId)
    if (!appeal) throw new Error('Appeal not found.')
    if (appeal.status !== 'pending') {
      const same = appeal.status === decision
        && appeal.ruling.reasons === String(reasons).trim()
        && (decision === 'rejected' || appeal.ruling.certifiedScore === Number(certifiedScore))
      if (same) return present({ ...data, events, records }, user.id)
      throw new Error('This appeal has already been ruled on.')
    }
    const event = events.find((item) => item.id === appeal.eventId)
    const latest = latestPublication(records, event.id)
    if (!latest || Number(rankingVersionReviewed) !== latest.version) {
      const error = new Error('This decision is based on a superseded ranking. Review the current version and rule again.')
      error.currentRankingVersion = latest ? latest.version : null
      throw error
    }
    const now = festivalTime(data.festival.clock)
    const beforeRow = latest.rankings.find((item) => item.entryId === appeal.entryId)
    let publication = null
    if (decision === 'accepted') {
      const submissions = records.evaluations
        .filter((item) => item.entryId === appeal.entryId && item.submissions.length)
        .map((item) => item.submissions[item.submissions.length - 1])
      const overrides = certifiedOverrides(records, event.id).get(appeal.entryId) || {}
      const averages = criterionAverages(submissions, overrides)
      if (Number(certifiedScore) === averages[appeal.criterion]) {
        throw new Error('The certified score must differ from the disputed average.')
      }
      appeal.status = 'accepted'
      appeal.ruling = {
        byId: user.id,
        at: now,
        reasons: String(reasons).trim(),
        certifiedScore: Number(certifiedScore),
        rankingVersionReviewed: Number(rankingVersionReviewed),
        resultingPublicationVersion: null,
      }
      const recomputed = computeRankings({ ...data, events }, records, event)
      publication = publishRanking({ ...data, events }, records, event, recomputed.rankings, user, now)
      appeal.ruling.resultingPublicationVersion = publication.version
    } else {
      appeal.status = 'rejected'
      appeal.ruling = {
        byId: user.id,
        at: now,
        reasons: String(reasons).trim(),
        certifiedScore: null,
        rankingVersionReviewed: Number(rankingVersionReviewed),
        resultingPublicationVersion: null,
      }
    }
    auditRecord(records, {
      category: 'ruling',
      action: decision === 'accepted' ? 'appeal_accepted' : 'appeal_rejected',
      event, entryId: appeal.entryId, actor: user, now,
      before: beforeRow
        ? { rank: beforeRow.rank, averages: beforeRow.averages, total: beforeRow.total, version: latest.version }
        : null,
      after: {
        decision,
        reasons: String(reasons).trim(),
        certifiedScore: decision === 'accepted' ? Number(certifiedScore) : null,
        resultingPublicationVersion: publication ? publication.version : null,
      },
    })
    const recipients = new Set([appeal.captainId])
    if (publication) {
      const beforeByEntry = new Map(latest.rankings.map((row) => [row.entryId, row]))
      for (const row of publication.rankings) {
        const before = beforeByEntry.get(row.entryId)
        if (!before || before.rank !== row.rank || before.total !== row.total
          || CRITERIA.some((criterion) => before.averages[criterion] !== row.averages[criterion])) {
          for (const memberId of row.memberIds) recipients.add(memberId)
        }
      }
    }
    notify(records, [...recipients].map((recipientId) => ({
      recipientId,
      type: 'appeal_ruled',
      eventCode: event.code,
      teamId: null,
      teamName: appeal.teamName,
      entryId: appeal.entryId,
      message: decision === 'accepted'
        ? `An appeal in ${event.code} was accepted and a new ranking (version ${publication.version}) has been published.`
        : `The appeal for team ${appeal.teamName} in ${event.code} was rejected. The ranking is unchanged.`,
      reason: String(reasons).trim(),
      createdAt: now,
    })))
    return present({ ...data, events, records }, user.id)
  },

}
