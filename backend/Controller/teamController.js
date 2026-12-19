const Event = require('../Models/Event')
const Invitation = require('../Models/Invitation')
const Team = require('../Models/Team')
const User = require('../Models/User')
const Entry = require('../Models/Entry')
const { TEAM_MAX_MEMBERS } = require('../utils/entryRules')
const { eventState, normalizeEmail, validEmail } = require('../utils/festivalRules')
const {
  withEntryTransaction,
  loadUsers,
  responseInvitation,
  responseTeam,
  notify,
} = require('../utils/entryService')
const { httpError } = require('../utils/httpError')

async function openCompetition(session, festival, eventId) {
  const event = await Event.findById(eventId).session(session)
  if (!event || !event.published || event.format !== 'Competition') {
    throw httpError(404, 'Published competition not found.')
  }
  if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
  if (eventState(event, festival.clock) !== 'Open') {
    throw httpError(409, 'Team changes are permitted only while registration for this competition is open.')
  }
  return event
}

async function teamResponses(teams, session) {
  if (!teams.length) return []
  const teamIds = teams.map((team) => team._id)
  const [invitations, activeEntries] = await Promise.all([
    Invitation.find({ teamId: { $in: teamIds }, status: 'pending' }).sort({ createdAt: 1, _id: 1 }).session(session).lean(),
    Entry.find({ teamId: { $in: teamIds }, status: { $in: ['confirmed', 'waiting'] } }).session(session).lean(),
  ])
  const memberIds = teams.flatMap((team) => team.memberIds)
  const usersById = await loadUsers(memberIds, session)
  return teams.map((team) => responseTeam(
    team,
    usersById,
    invitations.filter((item) => String(item.teamId) === String(team._id)),
    activeEntries.find((item) => String(item.teamId) === String(team._id)) || null
  ))
}

async function formTeam(req, res, next) {
  try {
    const code = String(req.body.eventCode || '').trim().toUpperCase()
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
    if (!name) throw httpError(400, 'A team name is required.')

    const team = await withEntryTransaction(async ({ session, festival, now }) => {
      const event = await Event.findOne({ code, published: true, format: 'Competition' }).session(session)
      if (!event) throw httpError(404, 'Published competition not found.')
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      if (eventState(event, festival.clock) !== 'Open') {
        throw httpError(409, 'Teams may be formed only while registration for this competition is open.')
      }
      const existing = await Team.findOne({ eventId: event._id, memberIds: req.user.id }).session(session)
      if (existing) throw httpError(409, `You already belong to a team in ${event.code}.`)

      const [created] = await Team.create([{
        eventId: event._id,
        eventCode: event.code,
        name,
        captainId: req.user.id,
        memberIds: [req.user.id],
        locked: false,
        activeEntryId: null,
      }], { session })

      // Forming a team expires the participant's other pending invitations
      // for this competition.
      await Invitation.updateMany(
        { eventId: event._id, recipientId: req.user.id, status: 'pending' },
        { $set: { status: 'expired', resolvedAt: now } },
        { session }
      )
      return created
    })

    const [response] = await teamResponses([team])
    return res.status(201).json({ message: `Team ${team.name} formed for ${team.eventCode}.`, team: response })
  } catch (error) {
    return next(error)
  }
}

async function getMyTeams(req, res, next) {
  try {
    const teams = await Team.find({ memberIds: req.user.id }).sort({ eventCode: 1, createdAt: 1 }).lean()
    const responses = await teamResponses(teams)
    return res.status(200).json({ teams: responses, count: responses.length })
  } catch (error) {
    return next(error)
  }
}

async function inviteToTeam(req, res, next) {
  try {
    const email = normalizeEmail(req.body.email)
    if (!validEmail(email)) throw httpError(400, 'Enter a valid email address.')

    const invitation = await withEntryTransaction(async ({ session, festival, now }) => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) throw httpError(404, 'Team not found.')
      if (String(team.captainId) !== req.user.id) {
        throw httpError(403, 'Only the captain may invite participants to this team.')
      }
      if (team.locked) throw httpError(409, 'This team roster is locked by its entry.')
      const event = await openCompetition(session, festival, team.eventId)
      if (team.memberIds.length >= TEAM_MAX_MEMBERS) {
        throw httpError(409, `A team may have at most ${TEAM_MAX_MEMBERS} members.`)
      }

      const recipient = await User.findOne({ email }).session(session)
      if (!recipient || recipient.role !== 'Participant') {
        throw httpError(404, 'No registered participant account uses that email address.')
      }
      if (team.memberIds.some((memberId) => String(memberId) === String(recipient._id))) {
        throw httpError(409, 'That participant is already a member of this team.')
      }
      const outstanding = await Invitation.findOne({
        teamId: team._id,
        recipientId: recipient._id,
        status: 'pending',
      }).session(session)
      if (outstanding) {
        throw httpError(409, 'This team already has an outstanding invitation for that participant.')
      }

      const captain = await User.findById(req.user.id).session(session)
      const [created] = await Invitation.create([{
        teamId: team._id,
        eventId: event._id,
        eventCode: event.code,
        teamName: team.name,
        senderId: captain._id,
        senderName: captain.name,
        recipientId: recipient._id,
        recipientName: recipient.name,
        recipientEmail: recipient.email,
        status: 'pending',
        createdAt: now,
        resolvedAt: null,
      }], { session })

      await notify(session, [{
        recipientId: recipient._id,
        type: 'invitation_received',
        eventCode: event.code,
        teamId: team._id,
        teamName: team.name,
        entryId: null,
        message: `${captain.name} invited you to join team ${team.name} in ${event.code}.`,
        reason: '',
        createdAt: now,
      }])
      return created
    })

    return res.status(201).json({
      message: `Invitation sent to ${invitation.recipientEmail}.`,
      invitation: responseInvitation(invitation),
    })
  } catch (error) {
    if (error.code === 11000) {
      return next(httpError(409, 'This team already has an outstanding invitation for that participant.'))
    }
    return next(error)
  }
}

async function revokeInvitation(req, res, next) {
  try {
    const invitation = await withEntryTransaction(async ({ session, now }) => {
      const record = await Invitation.findById(req.params.invitationId).session(session)
      if (!record) throw httpError(404, 'Invitation not found.')
      const team = await Team.findById(record.teamId).session(session)
      if (!team || String(team.captainId) !== req.user.id) {
        throw httpError(403, 'Only the captain may revoke this invitation.')
      }
      if (record.status !== 'pending') {
        throw httpError(409, 'Only an outstanding invitation can be revoked.')
      }
      record.status = 'revoked'
      record.resolvedAt = now
      await record.save({ session })
      await notify(session, [{
        recipientId: record.recipientId,
        type: 'invitation_revoked',
        eventCode: record.eventCode,
        teamId: record.teamId,
        teamName: record.teamName,
        entryId: null,
        message: `Your invitation to join team ${record.teamName} in ${record.eventCode} was revoked.`,
        reason: '',
        createdAt: now,
      }])
      return record
    })
    return res.status(200).json({ message: 'Invitation revoked.', invitation: responseInvitation(invitation) })
  } catch (error) {
    return next(error)
  }
}

async function acceptInvitation(req, res, next) {
  try {
    const team = await withEntryTransaction(async ({ session, festival, now }) => {
      const invitation = await Invitation.findById(req.params.invitationId).session(session)
      if (!invitation) throw httpError(404, 'Invitation not found.')
      if (String(invitation.recipientId) !== req.user.id) {
        throw httpError(403, 'Only the invitation recipient may accept it.')
      }
      if (invitation.status !== 'pending') {
        throw httpError(409, 'This invitation is no longer outstanding.')
      }
      const record = await Team.findById(invitation.teamId).session(session)
      if (!record) throw httpError(404, 'Team not found.')
      if (record.locked) throw httpError(409, 'This team roster is locked by its entry.')
      await openCompetition(session, festival, record.eventId)
      if (record.memberIds.length >= TEAM_MAX_MEMBERS) {
        throw httpError(409, `A team may have at most ${TEAM_MAX_MEMBERS} members.`)
      }
      const otherTeam = await Team.findOne({
        eventId: record.eventId,
        memberIds: req.user.id,
        _id: { $ne: record._id },
      }).session(session)
      if (otherTeam) {
        throw httpError(409, `You already belong to a team in ${record.eventCode}.`)
      }

      record.memberIds.push(req.user.id)
      await record.save({ session })
      invitation.status = 'accepted'
      invitation.resolvedAt = now
      await invitation.save({ session })

      // Joining a team expires the participant's other pending invitations
      // for this competition.
      await Invitation.updateMany(
        { eventId: record.eventId, recipientId: req.user.id, status: 'pending', _id: { $ne: invitation._id } },
        { $set: { status: 'expired', resolvedAt: now } },
        { session }
      )

      const recipient = await User.findById(req.user.id).session(session)
      await notify(session, [{
        recipientId: record.captainId,
        type: 'invitation_accepted',
        eventCode: record.eventCode,
        teamId: record._id,
        teamName: record.name,
        entryId: null,
        message: `${recipient.name} accepted your invitation to join team ${record.name} in ${record.eventCode}.`,
        reason: '',
        createdAt: now,
      }])
      return record
    })

    const [response] = await teamResponses([team])
    return res.status(200).json({ message: `You joined team ${team.name} in ${team.eventCode}.`, team: response })
  } catch (error) {
    return next(error)
  }
}

async function declineInvitation(req, res, next) {
  try {
    const invitation = await withEntryTransaction(async ({ session, now }) => {
      const record = await Invitation.findById(req.params.invitationId).session(session)
      if (!record) throw httpError(404, 'Invitation not found.')
      if (String(record.recipientId) !== req.user.id) {
        throw httpError(403, 'Only the invitation recipient may decline it.')
      }
      if (record.status !== 'pending') {
        throw httpError(409, 'This invitation is no longer outstanding.')
      }
      record.status = 'declined'
      record.resolvedAt = now
      await record.save({ session })
      const team = await Team.findById(record.teamId).session(session)
      const recipient = await User.findById(req.user.id).session(session)
      if (team) {
        await notify(session, [{
          recipientId: team.captainId,
          type: 'invitation_declined',
          eventCode: record.eventCode,
          teamId: record.teamId,
          teamName: record.teamName,
          entryId: null,
          message: `${recipient.name} declined your invitation to join team ${record.teamName} in ${record.eventCode}.`,
          reason: '',
          createdAt: now,
        }])
      }
      return record
    })
    return res.status(200).json({ message: 'Invitation declined.', invitation: responseInvitation(invitation) })
  } catch (error) {
    return next(error)
  }
}

async function leaveTeam(req, res, next) {
  try {
    const team = await withEntryTransaction(async ({ session, festival }) => {
      const record = await Team.findById(req.params.teamId).session(session)
      if (!record) throw httpError(404, 'Team not found.')
      if (!record.memberIds.some((memberId) => String(memberId) === req.user.id)) {
        throw httpError(403, 'You are not a member of this team.')
      }
      if (record.locked) throw httpError(409, 'Members may leave only while the roster is unlocked.')
      await openCompetition(session, festival, record.eventId)
      if (String(record.captainId) === req.user.id) {
        throw httpError(409, 'Transfer the captaincy to another accepted member before leaving.')
      }
      record.memberIds = record.memberIds.filter((memberId) => String(memberId) !== req.user.id)
      await record.save({ session })
      return record
    })
    return res.status(200).json({ message: `You left team ${team.name} in ${team.eventCode}.` })
  } catch (error) {
    return next(error)
  }
}

async function transferCaptaincy(req, res, next) {
  try {
    const memberId = String(req.body.memberId || '')
    const team = await withEntryTransaction(async ({ session, festival }) => {
      const record = await Team.findById(req.params.teamId).session(session)
      if (!record) throw httpError(404, 'Team not found.')
      if (String(record.captainId) !== req.user.id) {
        throw httpError(403, 'Only the captain may transfer the captaincy.')
      }
      if (record.locked) throw httpError(409, 'The captaincy is locked by this team entry.')
      await openCompetition(session, festival, record.eventId)
      if (memberId === req.user.id || !record.memberIds.some((item) => String(item) === memberId)) {
        throw httpError(400, 'Choose another accepted member of this team as captain.')
      }
      record.captainId = memberId
      await record.save({ session })
      return record
    })
    const [response] = await teamResponses([team])
    return res.status(200).json({ message: `Captaincy of team ${team.name} transferred.`, team: response })
  } catch (error) {
    return next(error)
  }
}

async function getReceivedInvitations(req, res, next) {
  try {
    const invitations = await Invitation.find({ recipientId: req.user.id })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
    return res.status(200).json({
      invitations: invitations.map(responseInvitation),
      count: invitations.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function getSentInvitations(req, res, next) {
  try {
    const invitations = await Invitation.find({ senderId: req.user.id })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
    return res.status(200).json({
      invitations: invitations.map(responseInvitation),
      count: invitations.length,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  formTeam,
  getMyTeams,
  inviteToTeam,
  revokeInvitation,
  acceptInvitation,
  declineInvitation,
  leaveTeam,
  transferCaptaincy,
  getReceivedInvitations,
  getSentInvitations,
}
