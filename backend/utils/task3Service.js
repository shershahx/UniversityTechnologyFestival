const Appeal = require('../Models/Appeal')
const AuditLog = require('../Models/AuditLog')
const Entry = require('../Models/Entry')
const Evaluation = require('../Models/Evaluation')
const Event = require('../Models/Event')
const Invoice = require('../Models/Invoice')
const Payment = require('../Models/Payment')
const RefundInstallment = require('../Models/RefundInstallment')
const ResultPublication = require('../Models/ResultPublication')
const { ensureInvoice, notify } = require('./entryService')
const { refundEntitlement } = require('./financeRules')
const { qualification, seatsRequired, sessionsOverlap } = require('./scheduleRules')
const { criterionAverages, rankTeams } = require('./resultsRules')

function buildAuditPayload({ category, action, event, entryId = null, actor, now, before, after }) {
  return {
    category,
    action,
    eventId: event._id,
    eventCode: event.code,
    entryId,
    actorId: actor ? actor.id || actor._id : null,
    actorName: actor && actor.name ? actor.name : 'System',
    at: now,
    before: before ?? null,
    after: after ?? null,
  }
}

async function audit(session, details) {
  await AuditLog.create([buildAuditPayload(details)], { session })
}

function responsePayment(payment) {
  return {
    id: String(payment._id),
    entryId: String(payment.entryId),
    eventCode: payment.eventCode,
    payerId: String(payment.payerId),
    payerName: payment.payerName,
    reference: payment.reference,
    amount: payment.amount,
    status: payment.status,
    submittedAt: payment.submittedAt,
    decidedAt: payment.decidedAt,
    rejectionReason: payment.rejectionReason || '',
    voidedReason: payment.voidedReason || '',
  }
}

function responseInstallment(installment) {
  return {
    id: String(installment._id),
    entryId: String(installment.entryId),
    eventCode: installment.eventCode,
    transactionId: installment.transactionId,
    amount: installment.amount,
    paidAt: installment.paidAt,
  }
}

// Statement for one entry: original fee, discount, charge, verified amount,
// balance, refund entitlement, installments and refund still due.
async function buildStatement(session, entry, event) {
  const invoice = await ensureInvoice(session, entry, event)
  if (!invoice) return null
  const [payments, installments] = await Promise.all([
    Payment.find({ entryId: entry._id }).sort({ submittedAt: 1, _id: 1 }).session(session).lean(),
    RefundInstallment.find({ entryId: entry._id }).sort({ paidAt: 1, _id: 1 }).session(session).lean(),
  ])
  const verifiedAmount = payments
    .filter((payment) => payment.status === 'verified')
    .reduce((total, payment) => total + payment.amount, 0)
  const refundsPaid = installments.reduce((total, item) => total + item.amount, 0)
  const balance = invoice.voidedAt ? 0 : Math.max(0, invoice.charge - verifiedAmount)
  return {
    entryId: String(entry._id),
    eventCode: entry.eventCode,
    format: entry.format,
    teamName: entry.teamName || '',
    captainId: String(entry.captainId),
    captainName: entry.captainName,
    roster: entry.roster.map((member) => ({ userId: String(member.userId), name: member.name })),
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
    installments: installments.map(responseInstallment),
    refundsPaid,
    refundDue: Math.max(0, invoice.refundEntitlement - refundsPaid),
    payments: payments.map(responsePayment),
    pendingPayment: payments.find((payment) => payment.status === 'pending')
      ? responsePayment(payments.find((payment) => payment.status === 'pending'))
      : null,
  }
}

// Void the outstanding balance and any pending submission, and record the
// refund entitlement for a withdrawal or cancellation.
async function closeInvoice(session, entry, event, kind, now, actor) {
  const invoice = await ensureInvoice(session, entry, event)
  if (!invoice) return null
  const payments = await Payment.find({ entryId: entry._id }).session(session)
  const verifiedAmount = payments
    .filter((payment) => payment.status === 'verified')
    .reduce((total, payment) => total + payment.amount, 0)
  for (const payment of payments) {
    if (payment.status === 'pending') {
      const before = { status: payment.status, reference: payment.reference }
      payment.status = 'voided'
      payment.voidedReason = kind === 'cancellation' ? 'cancellation' : 'withdrawal'
      payment.decidedAt = now
      await payment.save({ session })
      await audit(session, {
        category: 'payment', action: 'payment_voided', event, entryId: entry._id,
        actor: null, now, before, after: { status: 'voided', reason: payment.voidedReason },
      })
    }
  }
  const entitlement = refundEntitlement(kind, verifiedAmount)
  const changed = invoice.refundEntitlement !== entitlement || invoice.refundKind !== kind
  invoice.refundEntitlement = entitlement
  invoice.refundKind = kind
  if (!invoice.voidedAt && verifiedAmount < invoice.charge) invoice.voidedAt = now
  await invoice.save({ session })
  return { invoice, verifiedAmount, entitlement, changed }
}

// Conflicts for assigning `event` to `allocation`, identifying affected
// records without exposing another event's private roster.
async function findAllocationConflicts(session, event, allocation, venue) {
  const conflicts = []
  if (venue.seats < seatsRequired(event)) {
    conflicts.push({
      type: 'venue-capacity',
      eventCode: event.code,
      message: `Venue ${venue.code} has ${venue.seats} seats; ${event.code} needs ${seatsRequired(event)}.`,
    })
  }
  const scheduled = await Event.find({
    _id: { $ne: event._id },
    allocation: { $ne: null },
    cancelledAt: null,
  }).session(session).lean()
  const overlapping = scheduled.filter((other) => sessionsOverlap(allocation, other.allocation))

  for (const other of overlapping) {
    if (String(other.allocation.venueId) === String(allocation.venueId)) {
      conflicts.push({
        type: 'venue',
        eventCode: other.code,
        message: `Venue ${allocation.venueCode} is already booked by ${other.code} on ${other.allocation.day} ${other.allocation.start}-${other.allocation.end}.`,
      })
    }
    const sharedJudges = (event.judgeIds || []).filter((judgeId) => (other.judgeIds || [])
      .some((item) => String(item) === String(judgeId)))
    for (const judgeId of sharedJudges) {
      conflicts.push({
        type: 'judge',
        eventCode: other.code,
        judgeId: String(judgeId),
        message: `An assigned judge is already booked for ${other.code} at an overlapping time.`,
      })
    }
  }

  const confirmedHere = await Entry.find({ eventId: event._id, status: 'confirmed' }).session(session).lean()
  if (confirmedHere.length && overlapping.length) {
    const memberIds = [...new Set(confirmedHere.flatMap((entry) => entry.memberIds.map(String)))]
    const otherEntries = await Entry.find({
      eventId: { $in: overlapping.map((other) => other._id) },
      status: 'confirmed',
      memberIds: { $in: memberIds },
    }).session(session).lean()
    const nameById = new Map()
    for (const entry of confirmedHere) {
      for (const member of entry.roster) nameById.set(String(member.userId), member.name)
    }
    const seen = new Set()
    for (const otherEntry of otherEntries) {
      for (const memberId of otherEntry.memberIds.map(String)) {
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

// Eligible (qualified) teams of a competition after final attendance.
async function eligibleTeams(session, event) {
  const entries = await Entry.find({ eventId: event._id, status: 'confirmed' })
    .sort({ sequence: 1 }).session(session).lean()
  return entries.map((entry) => {
    const presentIds = (entry.attendance || [])
      .filter((decision) => decision.present)
      .map((decision) => String(decision.userId))
    const result = qualification(entry.memberIds, entry.captainId, presentIds)
    return { entry, ...result }
  })
}

async function certifiedOverrides(session, eventId) {
  const accepted = await Appeal.find({ eventId, status: 'accepted' }).session(session).lean()
  const byEntry = new Map()
  for (const appeal of accepted) {
    const key = String(appeal.entryId)
    if (!byEntry.has(key)) byEntry.set(key, {})
    byEntry.get(key)[appeal.criterion] = appeal.ruling.certifiedScore
  }
  return byEntry
}

// Current ranking rows from submitted evaluations and certified overrides.
async function computeRankings(session, event) {
  const teams = await eligibleTeams(session, event)
  const qualified = teams.filter((team) => team.qualified)
  const evaluations = await Evaluation.find({ eventId: event._id }).session(session).lean()
  const overrides = await certifiedOverrides(session, event._id)
  const ready = []
  for (const team of qualified) {
    const submissions = evaluations
      .filter((item) => String(item.entryId) === String(team.entry._id) && item.submissions.length)
      .map((item) => item.submissions[item.submissions.length - 1])
    ready.push({ team, submissions })
  }
  const complete = ready.filter((item) => item.submissions.length >= 3)
  const rankings = rankTeams(complete.map(({ team, submissions }) => ({
    entryId: String(team.entry._id),
    teamName: team.entry.teamName,
    captainId: String(team.entry.captainId),
    memberIds: team.entry.memberIds.map(String),
    sequence: team.entry.sequence,
    averages: criterionAverages(submissions, overrides.get(String(team.entry._id)) || {}),
  })))
  return { teams, qualified, ready, rankings }
}

function responsePublication(publication) {
  return {
    eventCode: publication.eventCode,
    version: publication.version,
    publishedAt: publication.publishedAt,
    rankings: publication.rankings.map((row) => ({
      entryId: String(row.entryId),
      teamName: row.teamName,
      captainId: String(row.captainId),
      memberIds: row.memberIds.map(String),
      rank: row.rank,
      averages: row.averages,
      total: row.total,
    })),
  }
}

async function latestPublication(session, eventId) {
  return ResultPublication.findOne({ eventId }).sort({ version: -1 }).session(session)
}

// Publish one new immutable ranking version.
async function publishRanking(session, event, rankings, actor, now) {
  const latest = await latestPublication(session, event._id)
  const version = latest ? latest.version + 1 : 1
  const [publication] = await ResultPublication.create([{
    eventId: event._id,
    eventCode: event.code,
    version,
    publishedAt: now,
    publishedById: actor.id || actor._id,
    rankings,
  }], { session })
  if (!event.firstResultsPublishedAt) {
    event.firstResultsPublishedAt = now
    await event.save({ session })
  }
  return publication
}

async function notifyMembers(session, memberIds, notice) {
  const unique = [...new Set(memberIds.map(String))]
  await notify(session, unique.map((recipientId) => ({ ...notice, recipientId })))
}

module.exports = {
  buildAuditPayload,
  audit,
  responsePayment,
  responseInstallment,
  buildStatement,
  closeInvoice,
  findAllocationConflicts,
  eligibleTeams,
  certifiedOverrides,
  computeRankings,
  responsePublication,
  latestPublication,
  publishRanking,
  notifyMembers,
}
