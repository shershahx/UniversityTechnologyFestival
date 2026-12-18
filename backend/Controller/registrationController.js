const mongoose = require('mongoose')
const Event = require('../Models/Event')
const Festival = require('../Models/Festival')
const Registration = require('../Models/Registration')
const { eventState } = require('../utils/festivalRules')
const { httpError } = require('../utils/httpError')

async function registerForEvent(req, res, next) {
  const session = await mongoose.startSession()
  let registrationId
  let eventCode
  try {
    await session.withTransaction(async () => {
      const festival = await Festival.findOne({ profileId: 'P20' }).session(session)
      if (!festival) throw httpError(404, 'Festival has not been configured yet.')
      const event = await Event.findOne({ code: String(req.params.code).trim().toUpperCase(), published: true }).session(session)
      if (!event) throw httpError(404, 'Published event not found.')
      if (eventState(event, festival.clock) !== 'Open') throw httpError(409, 'Registration is available only while the event is open.')

      const existing = await Registration.findOne({ userId: req.user.id, eventId: event._id }).session(session)
      if (existing) throw httpError(409, 'You are already registered for this event.')

      const availableEvent = await Event.findOneAndUpdate(
        { _id: event._id, registeredCount: { $lt: event.capacity } },
        { $inc: { registeredCount: 1 } },
        { new: true, session }
      )
      if (!availableEvent) throw httpError(409, 'This event has reached its entry capacity.')

      const [registration] = await Registration.create([{ userId: req.user.id, eventId: event._id }], { session })
      registrationId = registration._id
      eventCode = event.code
    })

    return res.status(201).json({ message: `Registration confirmed for ${eventCode}.`, registration: { id: String(registrationId), eventCode } })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'You are already registered for this event.'))
    return next(error)
  } finally {
    await session.endSession()
  }
}

async function getMyRegistrations(req, res, next) {
  try {
    const registrations = await Registration.find({ userId: req.user.id })
      .populate({ path: 'eventId', populate: { path: 'ownerId', select: 'name' } })
      .lean()
    const events = registrations.filter((item) => item.eventId?.published).map((item) => ({
      id: String(item._id),
      eventId: String(item.eventId._id),
      code: item.eventId.code,
      title: item.eventId.title,
      registeredAt: item.createdAt,
    }))
    return res.status(200).json({ registrations: events, count: events.length })
  } catch (error) {
    return next(error)
  }
}

module.exports = { registerForEvent, getMyRegistrations }
