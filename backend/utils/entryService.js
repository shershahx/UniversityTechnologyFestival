const mongoose = require('mongoose')
const Entry = require('../Models/Entry')
const Event = require('../Models/Event')
const Festival = require('../Models/Festival')
const Invitation = require('../Models/Invitation')
const Notice = require('../Models/Notice')
const Team = require('../Models/Team')
const User = require('../Models/User')
const { planSettlement } = require('./entryRules')
const { invoiceAmounts } = require('./financeRules')
const { httpError } = require('./httpError')

const PROFILE_ID = 'P20'

// Record times are festival-clock times: the festival clock governs all activity.
function festivalTime(clock) {
  return new Date(`${clock}:00+05:00`)
}

// Every entry, team, invitation and notice change runs in one transaction
// that also writes the festival record. Simultaneous requests therefore
// serialize against each other, so the allowance, capacity and priority
// rules hold under concurrency and invalid actions change nothing.
async function withEntryTransaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const festival = await Festival.findOne({ profileId: PROFILE_ID }).session(session)
      if (!festival) throw httpError(404, 'Festival has not been configured yet.')
      festival.policyRevision += 1
      await festival.save({ session })
      result = await work({ session, festival, now: festivalTime(festival.clock) })
    })
    return result
  } finally {
    await session.endSession()
  }
}

async function nextEntrySequence(session, festival) {
  festival.entrySequence += 1
  await festival.save({ session })
  return festival.entrySequence
}

async function loadUsers(ids, session) {
  const unique = [...new Set(ids.map(String))]
  if (!unique.length) return new Map()
  const query = User.find({ _id: { $in: unique } }, 'name email role division university').lean()
  if (session) query.session(session)
  const users = await query
  return new Map(users.map((user) => [String(user._id), user]))
}

function responseInvitation(invitation) {
  return {
    id: String(invitation._id),
    teamId: String(invitation.teamId),
    eventId: String(invitation.eventId),
    eventCode: invitation.eventCode,
    teamName: invitation.teamName,
    senderId: String(invitation.senderId),
    senderName: invitation.senderName,
    recipientId: String(invitation.recipientId),
    recipientName: invitation.recipientName,
    recipientEmail: invitation.recipientEmail,
    status: invitation.status,
    createdAt: invitation.createdAt,
    resolvedAt: invitation.resolvedAt,
  }
}

function responseEntry(entry) {
  return {
    id: String(entry._id),
    eventId: String(entry.eventId),
    eventCode: entry.eventCode,
    format: entry.format,
    teamId: entry.teamId ? String(entry.teamId) : null,
    teamName: entry.teamName || '',
    captainId: String(entry.captainId),
    captainName: entry.captainName,
    division: entry.division,
    roster: entry.roster.map((member) => ({ userId: String(member.userId), name: member.name })),
    status: entry.status,
    submittedAt: entry.submittedAt,
    confirmedAt: entry.confirmedAt,
    withdrawnAt: entry.withdrawnAt,
    withdrawalReason: entry.withdrawalReason || '',
    sequence: entry.sequence,
  }
}

function responseTeam(team, usersById, outstandingInvitations = [], activeEntry = null) {
  const captain = usersById.get(String(team.captainId))
  return {
    id: String(team._id),
    eventId: String(team.eventId),
    eventCode: team.eventCode,
    name: team.name,
    captainId: String(team.captainId),
    captainName: captain?.name || '',
    members: team.memberIds.map((memberId) => {
      const user = usersById.get(String(memberId))
      return { userId: String(memberId), name: user?.name || '', email: user?.email || '' }
    }),
    locked: team.locked,
    outstandingInvitations: outstandingInvitations.map(responseInvitation),
    registrationStatus: activeEntry ? activeEntry.status : 'not-entered',
    entryId: activeEntry ? String(activeEntry._id) : null,
  }
}

function responseNotice(notice) {
  return {
    id: String(notice._id),
    type: notice.type,
    eventCode: notice.eventCode || '',
    teamId: notice.teamId ? String(notice.teamId) : null,
    teamName: notice.teamName || '',
    entryId: notice.entryId ? String(notice.entryId) : null,
    message: notice.message,
    reason: notice.reason || '',
    createdAt: notice.createdAt,
    readAt: notice.readAt,
  }
}

async function notify(session, notices) {
  if (!notices.length) return
  await Notice.insertMany(notices, { session })
}

// One dated notice per entrant for an entry change.
function entryNotices(entry, type, message, now, reason = '') {
  return entry.roster.map((member) => ({
    recipientId: member.userId,
    type,
    eventCode: entry.eventCode,
    teamId: entry.teamId || null,
    teamName: entry.teamName || '',
    entryId: entry._id,
    message,
    reason,
    createdAt: now,
  }))
}

function entryLabel(entry) {
  return entry.format === 'Competition'
    ? `team ${entry.teamName} in ${entry.eventCode}`
    : `your entry in ${entry.eventCode}`
}

// Each confirmed entry carries one invoice, including entries confirmed
// before the program was released: create it from the original
// confirmation time when it does not exist yet.
async function ensureInvoice(session, entry, event) {
  const Invoice = require('../Models/Invoice')
  let invoice = await Invoice.findOne({ entryId: entry._id }).session(session)
  if (!invoice && entry.confirmedAt) {
    const amounts = invoiceAmounts(event.fee, entry.confirmedAt, event.opening, event.closing)
    const [created] = await Invoice.create([{
      entryId: entry._id,
      eventId: event._id,
      eventCode: event.code,
      originalFee: amounts.originalFee,
      discount: amounts.discount,
      charge: amounts.charge,
      confirmedAt: entry.confirmedAt,
    }], { session })
    invoice = created
  }
  return invoice
}

// Promote eligible waiting claims into vacancies across open events,
// lowest fee first, without displacing existing confirmations.
async function applySettlement(session, festival, now) {
  const [events, entries] = await Promise.all([
    Event.find({ published: true }).session(session).lean(),
    Entry.find({ status: { $in: ['confirmed', 'waiting'] } }).session(session).lean(),
  ])
  const plainEvents = events.map((event) => ({ ...event, id: String(event._id) }))
  const plainEntries = entries.map((entry) => ({
    ...entry,
    id: String(entry._id),
    eventId: String(entry.eventId),
    memberIds: entry.memberIds.map(String),
  }))
  const promotions = planSettlement(plainEvents, plainEntries, festival.clock)
  for (const promotion of promotions) {
    const entry = await Entry.findById(promotion.id).session(session)
    entry.status = 'confirmed'
    entry.confirmedAt = now
    await entry.save({ session })
    const event = events.find((item) => String(item._id) === String(entry.eventId))
    if (event) await ensureInvoice(session, entry, event)
    await Event.updateOne({ _id: entry.eventId }, { $inc: { registeredCount: 1 } }, { session })
    await notify(session, entryNotices(
      entry,
      'entry_promoted',
      `Promoted from the waiting list: ${entryLabel(entry)} is now confirmed.`,
      now
    ))
  }
  return promotions
}

// At a closing time, outstanding invitations and waiting entries expire,
// waiting teams unlock and confirmations stand.
async function expireClosedEvent(session, event, now) {
  await Invitation.updateMany(
    { eventId: event._id, status: 'pending' },
    { $set: { status: 'expired', resolvedAt: now } },
    { session }
  )
  const waiting = await Entry.find({ eventId: event._id, status: 'waiting' }).session(session)
  for (const entry of waiting) {
    entry.status = 'expired'
    await entry.save({ session })
    if (entry.teamId) {
      await Team.updateOne(
        { _id: entry.teamId, activeEntryId: entry._id },
        { $set: { locked: false, activeEntryId: null } },
        { session }
      )
    }
    await notify(session, entryNotices(
      entry,
      'entry_expired',
      `Registration closed for ${entry.eventCode}; the waiting-list entry for ${entryLabel(entry)} has expired.`,
      now
    ))
  }
  return waiting.length
}

module.exports = {
  PROFILE_ID,
  festivalTime,
  withEntryTransaction,
  nextEntrySequence,
  loadUsers,
  responseInvitation,
  responseEntry,
  responseTeam,
  responseNotice,
  notify,
  entryNotices,
  entryLabel,
  applySettlement,
  expireClosedEvent,
  ensureInvoice,
}
