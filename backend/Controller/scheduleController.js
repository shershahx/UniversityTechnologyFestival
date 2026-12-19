const Entry = require('../Models/Entry')
const Evaluation = require('../Models/Evaluation')
const Event = require('../Models/Event')
const User = require('../Models/User')
const Venue = require('../Models/Venue')
const {
  withEntryTransaction,
  applySettlement,
  entryNotices,
  notify,
} = require('../utils/entryService')
const { audit, buildStatement, findAllocationConflicts } = require('../utils/task3Service')
const { eventState } = require('../utils/festivalRules')
const { festivalDays, sessionsOverlap, validateSession } = require('../utils/scheduleRules')
const { httpError } = require('../utils/httpError')

function responseAllocation(event) {
  if (!event.allocation) return null
  return {
    venueId: String(event.allocation.venueId),
    venueCode: event.allocation.venueCode,
    day: event.allocation.day,
    start: event.allocation.start,
    end: event.allocation.end,
  }
}

async function programEvent(event, clock) {
  const [confirmed, waiting] = await Promise.all([
    Entry.countDocuments({ eventId: event._id, status: 'confirmed' }),
    Entry.countDocuments({ eventId: event._id, status: 'waiting' }),
  ])
  return {
    id: String(event._id),
    code: event.code,
    title: event.title,
    format: event.format,
    fee: event.fee,
    capacity: event.capacity,
    occupancy: confirmed,
    vacancies: Math.max(0, event.capacity - confirmed),
    queueSize: waiting,
    state: eventState(event, clock),
    allocation: responseAllocation(event),
    allocationVersion: event.allocationVersion || 0,
    cancelledAt: event.cancelledAt || null,
  }
}

// Visitors browse the three-day program by day and venue. Published events
// awaiting allocation remain available for registration as unscheduled;
// cancelled sessions leave the active schedule.
async function getProgram(req, res, next) {
  try {
    const Festival = require('../Models/Festival')
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    const dayFilter = String(req.query.day || '')
    const venueFilter = String(req.query.venue || '').trim().toUpperCase()
    const events = await Event.find({ published: true }).sort({ code: 1 }).lean()
    const presented = await Promise.all(events.map((event) => programEvent(event, festival.clock)))
    const days = festivalDays(festival.firstDate)
    const sessions = presented
      .filter((event) => event.allocation && !event.cancelledAt)
      .filter((event) => !dayFilter || event.allocation.day === dayFilter)
      .filter((event) => !venueFilter || event.allocation.venueCode === venueFilter)
      .sort((a, b) => a.allocation.day.localeCompare(b.allocation.day)
        || a.allocation.start.localeCompare(b.allocation.start)
        || a.code.localeCompare(b.code))
    return res.status(200).json({
      days,
      clock: festival.clock,
      sessions,
      unscheduled: presented.filter((event) => !event.allocation && !event.cancelledAt),
      cancelled: presented.filter((event) => event.cancelledAt),
    })
  } catch (error) {
    return next(error)
  }
}

async function ownedEvent(session, code, userId) {
  const event = await Event.findOne({ code }).session(session)
  if (!event) throw httpError(404, 'Event not found.')
  if (String(event.ownerId) !== userId) {
    throw httpError(403, 'Organizers may manage only their own events.')
  }
  return event
}

async function getAllocation(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const event = await Event.findOne({ code }).lean()
    if (!event) throw httpError(404, 'Event not found.')
    if (String(event.ownerId) !== req.user.id) {
      throw httpError(403, 'Organizers may inspect only their own events.')
    }
    return res.status(200).json({
      eventCode: event.code,
      allocation: responseAllocation(event),
      allocationVersion: event.allocationVersion || 0,
      judgeIds: (event.judgeIds || []).map(String),
      attendanceOpenedAt: event.attendanceOpenedAt || null,
      attendanceFinalAt: event.attendanceFinalAt || null,
      cancelledAt: event.cancelledAt || null,
    })
  } catch (error) {
    return next(error)
  }
}

async function allocateEvent(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const venueCode = String(req.body.venueCode || '').trim().toUpperCase()
    const day = String(req.body.day || '')
    const start = String(req.body.start || '')
    const end = String(req.body.end || '')
    const expectedVersion = Number(req.body.version)

    const outcome = await withEntryTransaction(async ({ session, festival, now }) => {
      const event = await ownedEvent(session, code, req.user.id)
      if (!event.published) throw httpError(409, 'Only a published event can be allocated.')
      if (event.cancelledAt) throw httpError(409, 'A cancelled event cannot be scheduled.')
      if (event.attendanceOpenedAt) {
        throw httpError(409, 'Attendance has opened; the venue and session are fixed.')
      }
      const venue = await Venue.findOne({ code: venueCode }).session(session)
      if (!venue) throw httpError(404, 'Venue not found.')
      if (!festivalDays(festival.firstDate).includes(day)) {
        throw httpError(400, 'Choose one of the three festival days.')
      }
      const sessionError = validateSession(start, end)
      if (sessionError) throw httpError(400, sessionError)

      const requested = { venueId: venue._id, venueCode: venue.code, day, start, end }
      const current = responseAllocation(event)
      // An identical request retried after a lost response leaves one
      // recorded outcome and repeats no effects.
      if (current && String(current.venueId) === String(venue._id)
        && current.day === day && current.start === start && current.end === end) {
        return { event, allocation: current, version: event.allocationVersion, repeated: true }
      }
      // A change based on an obsolete version of the session is rejected,
      // even if the requested time is otherwise available.
      if (!Number.isInteger(expectedVersion) || expectedVersion !== (event.allocationVersion || 0)) {
        return {
          conflict: true,
          message: 'This allocation is based on an obsolete version of the session. Retrieve the current allocation and try again.',
          currentAllocation: current,
          allocationVersion: event.allocationVersion || 0,
        }
      }
      const conflicts = await findAllocationConflicts(session, event, requested, venue)
      if (conflicts.length) {
        return {
          conflict: true,
          message: 'The requested allocation conflicts with existing commitments. The original program is unchanged.',
          conflicts,
          currentAllocation: current,
          allocationVersion: event.allocationVersion || 0,
        }
      }

      const firstAllocation = !event.allocation
      const before = current
      event.allocation = requested
      event.allocationVersion = (event.allocationVersion || 0) + 1
      await event.save({ session })
      await audit(session, {
        category: 'allocation',
        action: firstAllocation ? 'allocated' : 'moved',
        event,
        actor: { id: req.user.id, name: req.user.name },
        now,
        before,
        after: responseAllocation(event),
      })
      const confirmed = await Entry.find({ eventId: event._id, status: 'confirmed' }).session(session)
      for (const entry of confirmed) {
        await notify(session, entryNotices(
          entry,
          firstAllocation ? 'event_scheduled' : 'event_moved',
          firstAllocation
            ? `${event.code} is scheduled at ${venue.code} on ${day}, ${start}-${end}.`
            : `${event.code} has moved to ${venue.code} on ${day}, ${start}-${end}.`,
          now
        ))
      }
      // After a schedule change, settle eligible waiting claims.
      await applySettlement(session, festival, now)
      return {
        event,
        allocation: responseAllocation(event),
        version: event.allocationVersion,
        repeated: false,
      }
    })

    if (outcome.conflict) return res.status(409).json(outcome)
    return res.status(200).json({
      message: outcome.repeated
        ? `${code} is already allocated as requested.`
        : `${code} allocated to ${outcome.allocation.venueCode} on ${outcome.allocation.day}, ${outcome.allocation.start}-${outcome.allocation.end}.`,
      allocation: outcome.allocation,
      allocationVersion: outcome.version,
    })
  } catch (error) {
    return next(error)
  }
}

async function listJudges(req, res, next) {
  try {
    const judges = await User.find({ role: 'Judge' }, 'name email').sort({ name: 1 }).lean()
    return res.status(200).json({
      judges: judges.map((judge) => ({ id: String(judge._id), name: judge.name, email: judge.email })),
    })
  } catch (error) {
    return next(error)
  }
}

async function assignJudges(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const judgeIds = Array.isArray(req.body.judgeIds) ? req.body.judgeIds.map(String) : []
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const event = await ownedEvent(session, code, req.user.id)
      if (event.format !== 'Competition') {
        throw httpError(409, 'Only competitions require judges.')
      }
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      if (!event.allocation) {
        throw httpError(409, 'Schedule the competition before assigning its judges.')
      }
      if (judgeIds.length !== 3 || new Set(judgeIds).size !== 3) {
        throw httpError(400, 'Select three distinct judges.')
      }
      const judges = await User.find({ _id: { $in: judgeIds }, role: 'Judge' }).session(session).lean()
      if (judges.length !== 3) throw httpError(400, 'Every selected judge must hold a judge account.')
      const submitted = await Evaluation.countDocuments({
        eventId: event._id,
        'submissions.0': { $exists: true },
      }).session(session)
      const current = (event.judgeIds || []).map(String)
      const before = { judgeIds: current }
      const same = current.length === 3 && judgeIds.every((id) => current.includes(id))
      if (submitted > 0 && !same) {
        throw httpError(409, 'Judge assignments are fixed once the first evaluation is submitted.')
      }
      if (same) return { event, repeated: true }
      const others = await Event.find({
        _id: { $ne: event._id },
        allocation: { $ne: null },
        cancelledAt: null,
        judgeIds: { $in: judgeIds },
      }).session(session).lean()
      const clash = others.find((other) => sessionsOverlap(event.allocation, other.allocation))
      if (clash) {
        return {
          conflict: true,
          message: `An assigned judge is already booked for ${clash.code} at an overlapping time.`,
          conflicts: [{ type: 'judge', eventCode: clash.code }],
        }
      }
      event.judgeIds = judgeIds
      await event.save({ session })
      await audit(session, {
        category: 'judging', action: 'judge_assignment_changed', event,
        actor: { id: req.user.id, name: req.user.name }, now,
        before,
        after: { judgeIds: judgeIds.slice() },
      })
      return { event, repeated: false }
    })
    if (outcome.conflict) return res.status(409).json(outcome)
    return res.status(200).json({
      message: outcome.repeated ? 'Judges already assigned as requested.' : `Judges assigned to ${code}.`,
      judgeIds,
    })
  } catch (error) {
    return next(error)
  }
}

async function attendanceView(session, event) {
  const entries = await Entry.find({ eventId: event._id, status: 'confirmed' })
    .sort({ sequence: 1 }).session(session).lean()
  const rows = []
  for (const entry of entries) {
    const statement = await buildStatement(session, entry, event)
    const decisions = new Map((entry.attendance || []).map((item) => [String(item.userId), item.present]))
    rows.push({
      entryId: String(entry._id),
      teamName: entry.teamName || '',
      captainId: String(entry.captainId),
      captainName: entry.captainName,
      settled: statement ? statement.settled : false,
      balance: statement ? statement.balance : 0,
      members: entry.roster.map((member) => ({
        userId: String(member.userId),
        name: member.name,
        present: decisions.has(String(member.userId)) ? decisions.get(String(member.userId)) : null,
      })),
    })
  }
  return {
    eventCode: event.code,
    format: event.format,
    allocation: responseAllocation(event),
    attendanceOpenedAt: event.attendanceOpenedAt || null,
    attendanceFinalAt: event.attendanceFinalAt || null,
    entries: rows,
  }
}

async function openAttendance(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const view = await withEntryTransaction(async ({ session, festival, now }) => {
      const event = await ownedEvent(session, code, req.user.id)
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      if (!event.allocation) throw httpError(409, 'Attendance can open only for a scheduled event.')
      if (festival.clock < event.closing) {
        throw httpError(409, 'Attendance opens after registration closes.')
      }
      if (!event.attendanceOpenedAt) {
        const entries = await Entry.find({ eventId: event._id, status: 'confirmed' }).session(session)
        const before = { attendanceOpenedAt: null, confirmedEntryCount: entries.length }
        event.attendanceOpenedAt = now
        await event.save({ session })
        for (const entry of entries) {
          entry.attendance = entry.roster.map((member) => ({ userId: member.userId, present: null }))
          await entry.save({ session })
        }
        await audit(session, {
          category: 'attendance', action: 'attendance_opened', event,
          actor: { id: req.user.id, name: req.user.name }, now,
          before,
          after: { attendanceOpenedAt: event.attendanceOpenedAt, confirmedEntryCount: entries.length },
        })
      }
      return attendanceView(session, event)
    })
    return res.status(200).json({ message: `Attendance open for ${code}.`, ...view })
  } catch (error) {
    return next(error)
  }
}

async function getAttendance(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const event = await Event.findOne({ code })
    if (!event) throw httpError(404, 'Event not found.')
    if (String(event.ownerId) !== req.user.id) {
      throw httpError(403, 'Organizers may inspect only their own events.')
    }
    const view = await attendanceView(null, event)
    return res.status(200).json(view)
  } catch (error) {
    return next(error)
  }
}

async function saveAttendance(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const decisions = Array.isArray(req.body.decisions) ? req.body.decisions : []
    const view = await withEntryTransaction(async ({ session, now }) => {
      const event = await ownedEvent(session, code, req.user.id)
      if (!event.attendanceOpenedAt) throw httpError(409, 'Attendance has not opened for this event.')
      if (event.attendanceFinalAt) throw httpError(409, 'Final attendance cannot be revised.')
      const entries = await Entry.find({ eventId: event._id, status: 'confirmed' }).session(session)
      const entryById = new Map(entries.map((entry) => [String(entry._id), entry]))
      for (const decision of decisions) {
        const entry = entryById.get(String(decision.entryId))
        if (!entry) throw httpError(400, 'Attendance decisions must belong to confirmed entries of this event.')
        const record = (entry.attendance || []).find(
          (item) => String(item.userId) === String(decision.userId)
        )
        if (!record) throw httpError(400, 'Attendance decisions must belong to the confirmed roster.')
        if (decision.present === true) {
          const statement = await buildStatement(session, entry, event)
          if (!statement || !statement.settled) {
            throw httpError(409, 'Only members of fully settled entries may be marked present.')
          }
        }
        const before = { userId: String(record.userId), present: record.present }
        record.present = decision.present === true
        if (before.present !== record.present) {
          await audit(session, {
            category: 'attendance', action: 'attendance_member_decision', event,
            entryId: entry._id, actor: { id: req.user.id, name: req.user.name }, now,
            before,
            after: { userId: String(record.userId), present: record.present },
          })
        }
      }
      for (const entry of entries) await entry.save({ session })
      return attendanceView(session, event)
    })
    return res.status(200).json({ message: `Attendance saved for ${code}.`, ...view })
  } catch (error) {
    return next(error)
  }
}

async function finaliseAttendance(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const view = await withEntryTransaction(async ({ session, now }) => {
      const event = await ownedEvent(session, code, req.user.id)
      if (!event.attendanceOpenedAt) throw httpError(409, 'Attendance has not opened for this event.')
      if (!event.attendanceFinalAt) {
        const entries = await Entry.find({ eventId: event._id, status: 'confirmed' }).session(session).lean()
        const undecided = entries.some((entry) => (entry.attendance || [])
          .some((decision) => decision.present === null || decision.present === undefined)
          || (entry.attendance || []).length !== entry.roster.length)
        if (undecided) {
          throw httpError(409, 'Every confirmed member must receive a present or absent decision before attendance becomes final.')
        }
        const before = { attendanceFinalAt: null }
        event.attendanceFinalAt = now
        await event.save({ session })
        await audit(session, {
          category: 'attendance', action: 'attendance_finalized', event,
          actor: { id: req.user.id, name: req.user.name }, now,
          before,
          after: { attendanceFinalAt: event.attendanceFinalAt },
        })
      }
      return attendanceView(session, event)
    })
    return res.status(200).json({ message: `Attendance is final for ${code}.`, ...view })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  getProgram,
  getAllocation,
  allocateEvent,
  listJudges,
  assignJudges,
  openAttendance,
  getAttendance,
  saveAttendance,
  finaliseAttendance,
  responseAllocation,
}
