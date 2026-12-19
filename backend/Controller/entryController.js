const Entry = require('../Models/Entry')
const Event = require('../Models/Event')
const Invitation = require('../Models/Invitation')
const Team = require('../Models/Team')
const User = require('../Models/User')
const {
  MAX_CONFIRMED_ENTRIES,
  TEAM_MIN_MEMBERS,
  TEAM_MAX_MEMBERS,
  confirmedCounts,
  blockingMemberIds,
  hasScheduleConflict,
  memberSessionsFrom,
  sortClaims,
} = require('../utils/entryRules')
const { eventState } = require('../utils/festivalRules')
const {
  withEntryTransaction,
  nextEntrySequence,
  loadUsers,
  responseEntry,
  notify,
  entryNotices,
  entryLabel,
  applySettlement,
  ensureInvoice,
} = require('../utils/entryService')
const { buildStatement, closeInvoice, audit, eligibleTeams } = require('../utils/task3Service')
const { httpError } = require('../utils/httpError')

// Decide a new entry request after settling eligible waiting claims, so
// eligible waiting entries precede new applicants and no place remains
// vacant while an eligible claim exists.
async function submitEntry({ session, festival, now, event, captain, rosterUsers, team }) {
  await applySettlement(session, festival, now)

  const activeEntries = await Entry.find({ status: { $in: ['confirmed', 'waiting'] } }).session(session).lean()
  const counts = confirmedCounts(activeEntries.map((entry) => ({
    ...entry,
    memberIds: entry.memberIds.map(String),
  })))
  const occupancy = activeEntries.filter(
    (entry) => String(entry.eventId) === String(event._id) && entry.status === 'confirmed'
  ).length
  const vacancy = occupancy < event.capacity

  const draft = { eventId: String(event._id), memberIds: rosterUsers.map((user) => String(user._id)) }
  const blocking = blockingMemberIds(draft, counts)
  if (vacancy && blocking.length) {
    const names = rosterUsers
      .filter((user) => blocking.includes(String(user._id)))
      .map((user) => user.name)
    throw httpError(
      409,
      `Request declined: ${names.join(', ')} ha${names.length === 1 ? 's' : 've'} reached the limit of ${MAX_CONFIRMED_ENTRIES} confirmed entries.`
    )
  }
  // A conflict involving even one member prevents confirmation; it does
  // not prevent joining a full event's queue.
  if (vacancy && event.allocation) {
    const allEvents = await Event.find({ published: true }).session(session).lean()
    const plainEvents = allEvents.map((item) => ({ ...item, id: String(item._id) }))
    const plainEntries = activeEntries.map((item) => ({
      ...item, eventId: String(item.eventId), memberIds: item.memberIds.map(String),
    }))
    const { memberSessions } = memberSessionsFrom(plainEvents, plainEntries)
    if (hasScheduleConflict(draft, event.allocation, memberSessions)) {
      throw httpError(409, 'Request declined: a member of this entry is already confirmed in an overlapping session.')
    }
  }

  const status = vacancy ? 'confirmed' : 'waiting'
  const sequence = await nextEntrySequence(session, festival)
  const [entry] = await Entry.create([{
    eventId: event._id,
    eventCode: event.code,
    format: event.format,
    teamId: team ? team._id : null,
    teamName: team ? team.name : '',
    captainId: captain._id,
    captainName: captain.name,
    division: captain.division,
    roster: rosterUsers.map((user) => ({ userId: user._id, name: user.name })),
    memberIds: rosterUsers.map((user) => user._id),
    status,
    submittedAt: now,
    sequence,
    confirmedAt: status === 'confirmed' ? now : null,
  }], { session })

  if (status === 'confirmed') {
    await Event.updateOne({ _id: event._id }, { $inc: { registeredCount: 1 } }, { session })
    await ensureInvoice(session, entry, event)
  }
  if (team) {
    // Confirmation or waiting-list placement locks the roster and
    // captaincy and expires the team's outstanding invitations.
    team.locked = true
    team.activeEntryId = entry._id
    await team.save({ session })
    await Invitation.updateMany(
      { teamId: team._id, status: 'pending' },
      { $set: { status: 'expired', resolvedAt: now } },
      { session }
    )
  }
  await notify(session, entryNotices(
    entry,
    status === 'confirmed' ? 'entry_confirmed' : 'entry_waiting',
    status === 'confirmed'
      ? `Confirmed: ${entryLabel(entry)} has a place.`
      : `${entryLabel(entry)} is on the waiting list for ${event.code}.`,
    now
  ))
  return entry
}

async function requestWorkshopEntry(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const result = await withEntryTransaction(async ({ session, festival, now }) => {
      const event = await Event.findOne({ code, published: true, format: 'Workshop' }).session(session)
      if (!event) throw httpError(404, 'Published workshop not found.')
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      if (eventState(event, festival.clock) !== 'Open') {
        throw httpError(409, 'Entries are accepted only while registration for this workshop is open.')
      }
      const existing = await Entry.findOne({
        eventId: event._id,
        memberIds: req.user.id,
        status: { $in: ['confirmed', 'waiting'] },
      }).session(session)
      if (existing) return { entry: existing, duplicate: true }

      const entrant = await User.findById(req.user.id).session(session)
      const entry = await submitEntry({
        session, festival, now, event,
        captain: entrant, rosterUsers: [entrant], team: null,
      })
      return { entry, duplicate: false }
    })

    const { entry, duplicate } = result
    return res.status(duplicate ? 200 : 201).json({
      message: entry.status === 'confirmed'
        ? `Entry confirmed for ${entry.eventCode}.`
        : `You are on the waiting list for ${entry.eventCode}.`,
      entry: responseEntry(entry),
    })
  } catch (error) {
    return next(error)
  }
}

async function enterTeam(req, res, next) {
  try {
    const result = await withEntryTransaction(async ({ session, festival, now }) => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) throw httpError(404, 'Team not found.')
      if (String(team.captainId) !== req.user.id) {
        throw httpError(403, 'Only the captain may enter this team.')
      }
      if (team.locked && team.activeEntryId) {
        const existing = await Entry.findById(team.activeEntryId).session(session)
        if (existing && ['confirmed', 'waiting'].includes(existing.status)) {
          return { entry: existing, duplicate: true }
        }
      }
      const event = await Event.findById(team.eventId).session(session)
      if (!event || !event.published) throw httpError(404, 'Published competition not found.')
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      if (eventState(event, festival.clock) !== 'Open') {
        throw httpError(409, 'Entries are accepted only while registration for this competition is open.')
      }
      if (team.memberIds.length < TEAM_MIN_MEMBERS || team.memberIds.length > TEAM_MAX_MEMBERS) {
        throw httpError(409, `A team entry must submit ${TEAM_MIN_MEMBERS} to ${TEAM_MAX_MEMBERS} accepted members together.`)
      }
      const clash = await Entry.findOne({
        eventId: event._id,
        memberIds: { $in: team.memberIds },
        status: { $in: ['confirmed', 'waiting'] },
      }).session(session)
      if (clash) {
        throw httpError(409, 'A member of this team already has an active entry in this competition.')
      }

      const usersById = await loadUsers(team.memberIds, session)
      const rosterUsers = team.memberIds.map((memberId) => usersById.get(String(memberId)))
      const captain = usersById.get(String(team.captainId))
      const entry = await submitEntry({
        session, festival, now, event, captain, rosterUsers, team,
      })
      return { entry, duplicate: false }
    })

    const { entry, duplicate } = result
    return res.status(duplicate ? 200 : 201).json({
      message: entry.status === 'confirmed'
        ? `Team ${entry.teamName} is confirmed in ${entry.eventCode}.`
        : `Team ${entry.teamName} is on the waiting list for ${entry.eventCode}.`,
      entry: responseEntry(entry),
    })
  } catch (error) {
    return next(error)
  }
}

async function withdrawEntry(req, res, next) {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
    const entry = await withEntryTransaction(async ({ session, festival, now }) => {
      const record = await Entry.findById(req.params.entryId).session(session)
      if (!record) throw httpError(404, 'Entry not found.')
      const event = await Event.findById(record.eventId).session(session)
      if (!event) throw httpError(404, 'Event not found.')

      const isEntrantOrCaptain = String(record.captainId) === req.user.id
      const isOwner = String(event.ownerId) === req.user.id
      if (!isEntrantOrCaptain && !isOwner) {
        throw httpError(403, 'Only the entrant, the recorded captain or the event owner may withdraw this entry.')
      }
      // Repeating a withdrawal has no further effect.
      if (!['confirmed', 'waiting'].includes(record.status)) return record
      if (festival.clock >= event.closing) {
        throw httpError(409, 'Entries may be withdrawn only before registration closes.')
      }
      if (isOwner && !isEntrantOrCaptain && !reason) {
        throw httpError(400, 'The event owner must give a reason for withdrawing an entry.')
      }

      const wasConfirmed = record.status === 'confirmed'
      const kind = isOwner && !isEntrantOrCaptain ? 'organizer' : 'voluntary'
      record.status = 'withdrawn'
      record.withdrawnAt = now
      record.withdrawnById = req.user.id
      record.withdrawalReason = reason
      await record.save({ session })

      if (record.teamId) {
        await Team.updateOne(
          { _id: record.teamId, activeEntryId: record._id },
          { $set: { locked: false, activeEntryId: null } },
          { session }
        )
      }
      if (wasConfirmed) {
        await Event.updateOne({ _id: event._id }, { $inc: { registeredCount: -1 } }, { session })
      }
      if (wasConfirmed) {
        const closed = await closeInvoice(session, record, event, kind, now, { id: req.user.id, name: req.user.name })
        if (closed) {
          await audit(session, {
            category: 'payment', action: 'refund_entitlement', event, entryId: record._id,
            actor: { id: req.user.id, name: req.user.name }, now,
            before: null,
            after: { kind, entitlement: closed.entitlement, verifiedAmount: closed.verifiedAmount },
          })
        }
      }
      await notify(session, entryNotices(
        record,
        'entry_withdrawn',
        `Withdrawn: ${entryLabel(record)} was withdrawn from ${record.eventCode}.${reason ? ` Reason: ${reason}` : ''}`,
        now,
        reason
      ))

      // Settle all eligible waiting claims across open events.
      await applySettlement(session, festival, now)
      return record
    })

    return res.status(200).json({
      message: `Entry withdrawn from ${entry.eventCode}.`,
      entry: responseEntry(entry),
    })
  } catch (error) {
    return next(error)
  }
}

async function getMyEntries(req, res, next) {
  try {
    const entries = await Entry.find({ memberIds: req.user.id })
      .sort({ sequence: -1 })
      .lean()
    const confirmed = entries.filter((entry) => entry.status === 'confirmed').length
    const eventIds = [...new Set(entries.map((entry) => String(entry.eventId)))]
    const events = await Event.find({ _id: { $in: eventIds } }).lean()
    const eventById = new Map(events.map((event) => [String(event._id), event]))
    const withStatements = []
    for (const entry of entries) {
      const event = eventById.get(String(entry.eventId))
      const statement = event && entry.confirmedAt
        ? await buildStatement(null, entry, event)
        : null
      let standing = null
      if (event && event.format === 'Competition' && event.attendanceFinalAt
        && entry.status === 'confirmed') {
        const teams = await eligibleTeams(null, event)
        const team = teams.find((item) => String(item.entry._id) === String(entry._id))
        if (team) {
          standing = {
            qualified: team.qualified,
            exclusionReason: team.reason,
            presentCount: team.presentCount,
            required: team.required,
          }
        }
      }
      withStatements.push({
        ...responseEntry(entry),
        statement,
        attendance: (entry.attendance || []).map((decision) => ({
          userId: String(decision.userId),
          present: decision.present,
        })),
        standing,
      })
    }
    return res.status(200).json({
      entries: withStatements,
      confirmedCount: confirmed,
      remainingAllowance: Math.max(0, MAX_CONFIRMED_ENTRIES - confirmed),
      allowanceLimit: MAX_CONFIRMED_ENTRIES,
    })
  } catch (error) {
    return next(error)
  }
}

async function getEventClaims(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const event = await Event.findOne({ code }).lean()
    if (!event) throw httpError(404, 'Event not found.')
    if (String(event.ownerId) !== req.user.id) {
      throw httpError(403, 'Organizers may inspect only their own events.')
    }

    const [activeEntries, allActive] = await Promise.all([
      Entry.find({ eventId: event._id, status: { $in: ['confirmed', 'waiting'] } }).lean(),
      Entry.find({ status: 'confirmed' }, 'memberIds status').lean(),
    ])
    const counts = confirmedCounts(allActive.map((entry) => ({
      ...entry,
      memberIds: entry.memberIds.map(String),
    })))
    const confirmed = activeEntries
      .filter((entry) => entry.status === 'confirmed')
      .sort((a, b) => a.sequence - b.sequence)
    const waiting = sortClaims(activeEntries.filter((entry) => entry.status === 'waiting'))
    const occupancy = confirmed.length

    const claims = [...confirmed, ...waiting].map((entry, index) => {
      const blockingIds = entry.status === 'waiting'
        ? blockingMemberIds({ memberIds: entry.memberIds.map(String) }, counts)
        : []
      return {
        ...responseEntry(entry),
        queuePosition: entry.status === 'waiting' ? waiting.indexOf(entry) + 1 : null,
        claimOrder: index + 1,
        blockingMembers: entry.roster
          .filter((member) => blockingIds.includes(String(member.userId)))
          .map((member) => ({ userId: String(member.userId), name: member.name })),
      }
    })

    return res.status(200).json({
      event: {
        id: String(event._id),
        code: event.code,
        title: event.title,
        format: event.format,
        capacity: event.capacity,
        fee: event.fee,
        opening: event.opening,
        closing: event.closing,
        published: event.published,
      },
      capacity: event.capacity,
      occupancy,
      vacancies: Math.max(0, event.capacity - occupancy),
      queueSize: waiting.length,
      claims,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  requestWorkshopEntry,
  enterTeam,
  withdrawEntry,
  getMyEntries,
  getEventClaims,
}
