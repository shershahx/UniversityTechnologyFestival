const AuditLog = require('../Models/AuditLog')
const Entry = require('../Models/Entry')
const Event = require('../Models/Event')
const Invitation = require('../Models/Invitation')
const Team = require('../Models/Team')
const {
  withEntryTransaction,
  applySettlement,
  entryNotices,
  notify,
} = require('../utils/entryService')
const { audit, closeInvoice } = require('../utils/task3Service')
const { httpError } = require('../utils/httpError')

// The administrator may cancel a published event until attendance opens.
// Cancellation releases the venue, judges and active entries, ends pending
// invitations, preserves the public cancellation record and makes every
// verified payment fully refundable.
async function cancelEvent(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const outcome = await withEntryTransaction(async ({ session, festival, now }) => {
      const event = await Event.findOne({ code }).session(session)
      if (!event) throw httpError(404, 'Event not found.')
      if (event.cancelledAt) return { event, repeated: true }
      if (!event.published) throw httpError(409, 'Only a published event can be cancelled.')
      if (event.attendanceOpenedAt) {
        throw httpError(409, 'An event cannot be cancelled once attendance has opened.')
      }

      const before = {
        allocation: event.allocation
          ? {
            venueCode: event.allocation.venueCode,
            day: event.allocation.day,
            start: event.allocation.start,
            end: event.allocation.end,
          }
          : null,
        judgeIds: (event.judgeIds || []).map(String),
        registeredCount: event.registeredCount,
      }
      event.cancelledAt = now
      event.cancelledById = req.user.id
      event.allocation = null
      event.judgeIds = []
      event.registeredCount = 0
      await event.save({ session })

      await Invitation.updateMany(
        { eventId: event._id, status: 'pending' },
        { $set: { status: 'expired', resolvedAt: now } },
        { session }
      )

      const entries = await Entry.find({ eventId: event._id }).session(session)
      const notified = new Set()
      for (const entry of entries) {
        const wasActive = ['confirmed', 'waiting'].includes(entry.status)
        const wasConfirmed = entry.status === 'confirmed'
        if (wasActive) {
          entry.status = 'withdrawn'
          entry.withdrawnAt = now
          entry.withdrawnById = req.user.id
          entry.withdrawalReason = 'Event cancelled'
          await entry.save({ session })
          if (entry.teamId) {
            await Team.updateOne(
              { _id: entry.teamId, activeEntryId: entry._id },
              { $set: { locked: false, activeEntryId: null } },
              { session }
            )
          }
        }
        // Every verified payment becomes fully refundable, including
        // payments on previously withdrawn entries; this entitlement
        // replaces any earlier entitlement.
        let refundChanged = false
        if (entry.confirmedAt) {
          const closed = await closeInvoice(session, entry, event, 'cancellation', now, null)
          refundChanged = Boolean(closed && closed.changed && closed.verifiedAmount > 0)
        }
        if (wasActive || refundChanged) {
          await notify(session, entryNotices(
            entry,
            'event_cancelled',
            wasActive
              ? `${event.code} has been cancelled; the entry for ${entry.format === 'Competition' ? `team ${entry.teamName}` : 'your place'} is withdrawn${wasConfirmed ? ' and any verified payment is fully refundable' : ''}.`
              : `${event.code} has been cancelled; your refund entitlement is now the full verified amount.`,
            now
          ))
          for (const member of entry.roster) notified.add(String(member.userId))
        }
      }

      await audit(session, {
        category: 'cancellation', action: 'event_cancelled', event,
        actor: { id: req.user.id, name: req.user.name }, now,
        before,
        after: { cancelledAt: now, notifiedEntrants: notified.size },
      })

      // Settle eligible claims elsewhere without admitting anyone to the
      // cancelled event.
      await applySettlement(session, festival, now)
      return { event, repeated: false }
    })
    return res.status(200).json({
      message: outcome.repeated ? `${code} is already cancelled.` : `${code} cancelled.`,
      eventCode: code,
      cancelledAt: outcome.event.cancelledAt,
    })
  } catch (error) {
    return next(error)
  }
}

// Trace allocations, payments, cancellations and rulings by event and action.
async function auditTrace(req, res, next) {
  try {
    const filter = {}
    if (req.query.eventCode) filter.eventCode = String(req.query.eventCode).trim().toUpperCase()
    if (req.query.category) filter.category = String(req.query.category)
    const records = await AuditLog.find(filter).sort({ at: 1, _id: 1 }).lean()
    return res.status(200).json({
      records: records.map((record) => ({
        id: String(record._id),
        category: record.category,
        action: record.action,
        eventCode: record.eventCode,
        entryId: record.entryId ? String(record.entryId) : null,
        actorName: record.actorName,
        at: record.at,
        before: record.before,
        after: record.after,
      })),
      count: records.length,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = { cancelEvent, auditTrace }
