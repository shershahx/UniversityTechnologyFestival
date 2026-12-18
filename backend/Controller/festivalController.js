const mongoose = require('mongoose')
const Event = require('../Models/Event')
const Festival = require('../Models/Festival')
const User = require('../Models/User')
const { USER_ROLES, eventState, validDate, validDateTime } = require('../utils/festivalRules')
const { expireClosedEvent, festivalTime } = require('../utils/entryService')
const { httpError } = require('../utils/httpError')

const PROFILE_ID = 'P20'

async function getFestival(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: PROFILE_ID })
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    return res.status(200).json({ festival: festival.toJSON(), timeZone: 'Asia/Karachi' })
  } catch (error) {
    return next(error)
  }
}

async function configureFestival(req, res, next) {
  const session = await mongoose.startSession()
  let created = false
  let festivalId
  try {
    const { title, firstDate, clock } = req.body
    if (typeof title !== 'string' || !title.trim() || !validDate(firstDate)) {
      throw httpError(400, 'A festival title and valid first date are required.')
    }

    await session.withTransaction(async () => {
      let festival = await Festival.findOne({ profileId: PROFILE_ID }).session(session)
      const events = await Event.find({}, 'code opening closing').session(session).lean()
      const midnight = `${firstDate}T00:00`
      const invalid = events.find((event) => !validDateTime(event.opening) || !validDateTime(event.closing) || event.opening >= event.closing || event.closing >= midnight)
      if (invalid) throw httpError(409, `Festival date would invalidate event ${invalid.code}.`)

      if (!festival) {
        if (!validDateTime(clock)) throw httpError(400, 'A valid initial festival clock in Pakistan time is required.')
        const [newFestival] = await Festival.create([{
          profileId: PROFILE_ID,
          title: title.trim(),
          firstDate,
          clock,
          datesLocked: false,
        }], { session })
        festivalId = newFestival._id
        created = true
        return
      }

      if (clock && clock !== festival.clock) throw httpError(400, 'Use Advance Clock to change the stored festival clock.')
      if (festival.datesLocked && firstDate !== festival.firstDate) {
        throw httpError(409, 'Festival dates are permanently locked after the first event publication.')
      }
      festival.title = title.trim()
      festival.firstDate = firstDate
      festival.policyRevision += 1
      await festival.save({ session })
      festivalId = festival._id
    })

    const festival = await Festival.findById(festivalId)
    return res.status(created ? 201 : 200).json({ message: created ? 'Festival configured.' : 'Festival configuration saved.', festival: festival.toJSON() })
  } catch (error) {
    return next(error)
  } finally {
    await session.endSession()
  }
}

async function advanceClock(req, res, next) {
  const session = await mongoose.startSession()
  let festivalId
  try {
    const { clock } = req.body
    if (!validDateTime(clock)) throw httpError(400, 'Enter a valid festival date and time in Pakistan time.')

    await session.withTransaction(async () => {
      const festival = await Festival.findOne({ profileId: PROFILE_ID }).session(session)
      if (!festival) throw httpError(404, 'Configure the festival before advancing its clock.')
      if (clock <= festival.clock) throw httpError(400, 'The festival clock can only advance to a later date and time.')
      festival.clock = clock
      festival.policyRevision += 1
      await festival.save({ session })
      festivalId = festival._id

      // Every closing time crossed by the advance takes effect:
      // outstanding invitations and waiting entries expire, waiting
      // teams unlock and confirmations stand.
      const closedEvents = await Event.find({ published: true, closing: { $lte: clock } })
        .sort({ closing: 1, code: 1 })
        .session(session)
      for (const event of closedEvents) {
        await expireClosedEvent(session, event, festivalTime(clock))
      }
    })

    const festival = await Festival.findById(festivalId)
    return res.status(200).json({ message: 'Festival clock advanced.', festival: festival.toJSON(), timeZone: 'Asia/Karachi' })
  } catch (error) {
    return next(error)
  } finally {
    await session.endSession()
  }
}

async function adminDashboard(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: PROFILE_ID })
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')

    const [userCounts, events] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Event.find({}, 'published opening closing'),
    ])

    const accounts = Object.fromEntries(USER_ROLES.map((role) => [role, 0]))
    userCounts.forEach(({ _id, count }) => { accounts[_id] = count })
    const eventCounts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0 }
    events.forEach((event) => { eventCounts[eventState(event, festival.clock)] += 1 })

    return res.status(200).json({
      festival: festival.toJSON(),
      accounts,
      events: eventCounts,
      timeZone: 'Asia/Karachi',
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = { getFestival, configureFestival, advanceClock, adminDashboard }
