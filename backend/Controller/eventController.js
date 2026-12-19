const mongoose = require('mongoose')
const Entry = require('../Models/Entry')
const Event = require('../Models/Event')
const Festival = require('../Models/Festival')
const User = require('../Models/User')
const { eventState, validateEvent } = require('../utils/festivalRules')
const { seatsRequired } = require('../utils/scheduleRules')
const Venue = require('../Models/Venue')
const { httpError } = require('../utils/httpError')

const PAGE_SIZE = 6

function responseEvent(event, clock, stats = {}) {
  const owner = event.ownerId && typeof event.ownerId === 'object' ? event.ownerId : null
  const occupancy = stats.occupancy ?? (event.registeredCount || 0)
  const queueSize = stats.queueSize ?? 0
  return {
    id: String(event._id),
    code: event.code,
    title: event.title,
    description: event.description,
    format: event.format,
    capacity: event.capacity,
    fee: event.fee,
    opening: event.opening,
    closing: event.closing,
    ownerId: String(owner?._id || event.ownerId),
    organizerName: owner?.name || '',
    published: event.published,
    registeredCount: event.registeredCount || 0,
    occupancy,
    vacancies: Math.max(0, event.capacity - occupancy),
    queueSize,
    state: eventState(event, clock),
    allocation: event.allocation
      ? {
        venueId: String(event.allocation.venueId),
        venueCode: event.allocation.venueCode,
        day: event.allocation.day,
        start: event.allocation.start,
        end: event.allocation.end,
      }
      : null,
    allocationVersion: event.allocationVersion || 0,
    judgeIds: (event.judgeIds || []).map(String),
    attendanceOpenedAt: event.attendanceOpenedAt || null,
    attendanceFinalAt: event.attendanceFinalAt || null,
    cancelledAt: event.cancelledAt || null,
    firstResultsPublishedAt: event.firstResultsPublishedAt || null,
  }
}

// Occupancy, vacancies and queue size for a set of events, from entries.
async function entryStatsByEvent(events) {
  const stats = new Map(events.map((event) => [String(event._id), { occupancy: 0, queueSize: 0 }]))
  if (!events.length) return stats
  const rows = await Entry.aggregate([
    { $match: { eventId: { $in: events.map((event) => event._id) }, status: { $in: ['confirmed', 'waiting'] } } },
    { $group: { _id: { eventId: '$eventId', status: '$status' }, count: { $sum: 1 } } },
  ])
  for (const row of rows) {
    const item = stats.get(String(row._id.eventId))
    if (!item) continue
    if (row._id.status === 'confirmed') item.occupancy = row.count
    if (row._id.status === 'waiting') item.queueSize = row.count
  }
  return stats
}

async function withStats(events, clock) {
  const stats = await entryStatsByEvent(events)
  return events.map((event) => responseEvent(event, clock, stats.get(String(event._id))))
}

function codeOrder(a, b) {
  return a.code.localeCompare(b.code, 'en', { sensitivity: 'base' })
}

async function getCatalog(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')

    const search = String(req.query.search || '').trim().toLocaleLowerCase()
    const format = String(req.query.format || '')
    const state = String(req.query.state || '')
    const sort = String(req.query.sort || 'default')
    const direction = String(req.query.direction || 'asc')
    const page = Number(req.query.page || 1)

    if (format && !['Workshop', 'Competition'].includes(format)) throw httpError(400, 'Format must be Workshop or Competition.')
    if (state && !['Open', 'Closed', 'Upcoming'].includes(state)) throw httpError(400, 'Choose Open, Closed or Upcoming as the event state.')
    if (!['default', 'fee', 'closing'].includes(sort) || !['asc', 'desc'].includes(direction)) throw httpError(400, 'Choose a supported event sort and direction.')
    if (!Number.isInteger(page) || page < 1) throw httpError(400, 'Page must be a positive whole number.')

    const allPublished = await Event.find({ published: true }).populate('ownerId', 'name').lean()
    const matching = allPublished.filter((event) => {
      if (search && !event.title.toLocaleLowerCase().includes(search)) return false
      if (format && event.format !== format) return false
      if (state && eventState(event, festival.clock) !== state) return false
      return true
    })

    matching.sort((a, b) => {
      if (sort === 'fee') return (a.fee - b.fee) * (direction === 'desc' ? -1 : 1) || codeOrder(a, b)
      if (sort === 'closing') return a.closing.localeCompare(b.closing) * (direction === 'desc' ? -1 : 1) || codeOrder(a, b)
      const stateOrder = { Open: 0, Closed: 1, Upcoming: 2, Cancelled: 3, Draft: 4 }
      return stateOrder[eventState(a, festival.clock)] - stateOrder[eventState(b, festival.clock)] || a.closing.localeCompare(b.closing) || codeOrder(a, b)
    })

    const count = matching.length
    const events = await withStats(matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), festival.clock)
    return res.status(200).json({ events, count, page, pageSize: PAGE_SIZE, totalPages: Math.ceil(count / PAGE_SIZE), clock: festival.clock })
  } catch (error) {
    return next(error)
  }
}

async function getDeadlines(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    const events = await Event.find({ published: true, closing: { $gt: festival.clock } }).populate('ownerId', 'name').lean()
    events.sort((a, b) => a.closing.localeCompare(b.closing) || codeOrder(a, b))
    return res.status(200).json({ events: await withStats(events.slice(0, 3), festival.clock), clock: festival.clock })
  } catch (error) {
    return next(error)
  }
}

async function getEvent(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const [event, festival] = await Promise.all([
      Event.findOne({ code }).populate('ownerId', 'name').lean(),
      Festival.findOne({ profileId: 'P20' }).lean(),
    ])
    if (!event || !festival) throw httpError(404, 'Event not found.')
    if (!event.published && req.user?.role !== 'Admin' && String(event.ownerId?._id || event.ownerId) !== req.user?.id) {
      throw httpError(404, 'Event not found.')
    }
    const [response] = await withStats([event], festival.clock)
    return res.status(200).json({ event: response, clock: festival.clock })
  } catch (error) {
    return next(error)
  }
}

async function getOwnedEvents(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    const search = String(req.query.search || '').trim().toLocaleLowerCase()
    const events = await Event.find({ ownerId: req.user.id }).populate('ownerId', 'name').lean()
    const matching = events.filter((event) => !search || event.title.toLocaleLowerCase().includes(search) || event.code.toLocaleLowerCase().includes(search))
    matching.sort((a, b) => a.code.localeCompare(b.code, 'en', { sensitivity: 'base' }))
    return res.status(200).json({ events: await withStats(matching, festival.clock), count: matching.length, clock: festival.clock })
  } catch (error) {
    return next(error)
  }
}

async function getAdminEvents(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    const page = Number(req.query.page || 1)
    if (!Number.isInteger(page) || page < 1) throw httpError(400, 'Page must be a positive whole number.')
    const events = await Event.find().populate('ownerId', 'name').lean()
    events.sort((a, b) => a.code.localeCompare(b.code, 'en', { sensitivity: 'base' }))
    const count = events.length
    const items = await withStats(events.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), festival.clock)
    return res.status(200).json({ events: items, count, page, pageSize: PAGE_SIZE, totalPages: Math.ceil(count / PAGE_SIZE), clock: festival.clock })
  } catch (error) {
    return next(error)
  }
}

async function getOwnedEventStats(req, res, next) {
  try {
    const festival = await Festival.findOne({ profileId: 'P20' }).lean()
    if (!festival) throw httpError(404, 'Festival has not been configured yet.')
    const events = await Event.find({ ownerId: req.user.id }).lean()
    const counts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0 }
    events.forEach((event) => { counts[eventState(event, festival.clock)] += 1 })
    return res.status(200).json({ counts, clock: festival.clock, timeZone: 'Asia/Karachi' })
  } catch (error) {
    return next(error)
  }
}

async function createEvent(req, res, next) {
  const session = await mongoose.startSession()
  let createdId
  let currentClock
  try {
    await session.withTransaction(async () => {
      const festival = await Festival.findOne({ profileId: 'P20' }).session(session)
      if (!festival) throw httpError(409, 'The administrator must configure the festival first.')
      const values = {
        code: typeof req.body.code === 'string' ? req.body.code.trim() : '',
        title: req.body.title,
        description: req.body.description,
        format: req.body.format,
        capacity: Number(req.body.capacity),
        fee: Number(req.body.fee),
        opening: req.body.opening,
        closing: req.body.closing,
        ownerId: req.user.id,
        published: false,
        registeredCount: 0,
      }
      const existing = await Event.find().session(session).lean()
      const validationError = validateEvent(values, festival, existing)
      if (validationError) throw httpError(400, validationError)
      const [event] = await Event.create([values], { session })
      await Festival.updateOne({ _id: festival._id }, { $inc: { policyRevision: 1 } }, { session })
      createdId = event._id
      currentClock = festival.clock
    })
    const event = await Event.findById(createdId).populate('ownerId', 'name').lean()
    const [response] = await withStats([event], currentClock)
    return res.status(201).json({ message: 'Draft event created.', event: response })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, `Event code ${req.body.code} is already in use.`))
    return next(error)
  } finally {
    await session.endSession()
  }
}

async function updateEvent(req, res, next) {
  const session = await mongoose.startSession()
  let updatedId
  try {
    await session.withTransaction(async () => {
      const code = String(req.params.code).trim().toUpperCase()
      const current = await Event.findOne({ code }).session(session)
      if (!current) throw httpError(404, 'Event not found.')
      if (current.ownerId.toString() !== req.user.id) throw httpError(403, 'Only the event owner can edit this record.')
      if (Object.hasOwn(req.body, 'code') && String(req.body.code).toUpperCase() !== current.code) {
        throw httpError(400, 'Event codes are immutable and cannot be changed.')
      }
      if (Object.hasOwn(req.body, 'published')) throw httpError(400, 'Use Publish or Unpublish to change event publication.')
      if (current.cancelledAt) throw httpError(409, 'A cancelled event cannot be edited or reopened.')

      const festival = await Festival.findOne({ profileId: 'P20' }).session(session)
      if (!festival) throw httpError(409, 'The festival is not configured.')
      const allowedFields = ['title', 'description', 'format', 'capacity', 'fee', 'opening', 'closing']
      const candidate = current.toObject()
      allowedFields.forEach((field) => {
        if (Object.hasOwn(req.body, field)) candidate[field] = req.body[field]
      })
      candidate.title = typeof candidate.title === 'string' ? candidate.title.trim() : candidate.title
      candidate.description = typeof candidate.description === 'string' ? candidate.description.trim() : candidate.description
      candidate.capacity = Number(candidate.capacity)
      candidate.fee = Number(candidate.fee)

      const eventHasOpened = current.published && festival.clock >= current.opening
      if (eventHasOpened) {
        const protectedChanges = ['format', 'capacity', 'fee', 'opening', 'closing']
        if (protectedChanges.some((field) => String(candidate[field]) !== String(current[field]))) {
          throw httpError(409, 'After a published event opens, only its title and description can be edited.')
        }
      }

      const allEvents = await Event.find().session(session).lean()
      const validationError = validateEvent(candidate, festival, allEvents, current._id)
      if (validationError) throw httpError(400, validationError)
      if (current.allocation) {
        const venue = await Venue.findById(current.allocation.venueId).session(session).lean()
        if (venue && seatsRequired(candidate) > venue.seats) {
          throw httpError(409, `This change would break the existing allocation: ${venue.code} has ${venue.seats} seats and the event would need ${seatsRequired(candidate)}.`)
        }
      }
      current.set({
        title: candidate.title,
        description: candidate.description,
        format: candidate.format,
        capacity: candidate.capacity,
        fee: candidate.fee,
        opening: candidate.opening,
        closing: candidate.closing,
      })
      await current.save({ session })
      await Festival.updateOne({ _id: festival._id }, { $inc: { policyRevision: 1 } }, { session })
      updatedId = current._id
    })
    const [event, festival] = await Promise.all([
      Event.findById(updatedId).populate('ownerId', 'name').lean(),
      Festival.findOne({ profileId: 'P20' }).lean(),
    ])
    const [response] = await withStats([event], festival.clock)
    return res.status(200).json({ message: 'Event saved.', event: response })
  } catch (error) {
    return next(error)
  } finally {
    await session.endSession()
  }
}

async function setPublication(req, res, next) {
  const session = await mongoose.startSession()
  let changedId
  try {
    if (typeof req.body.published !== 'boolean') throw httpError(400, 'Published must be true or false.')
    await session.withTransaction(async () => {
      const code = String(req.params.code).trim().toUpperCase()
      const event = await Event.findOne({ code }).session(session)
      if (!event) throw httpError(404, 'Event not found.')
      if (event.ownerId.toString() !== req.user.id) throw httpError(403, 'Only the event owner can publish or unpublish this record.')
      if (event.cancelledAt) throw httpError(409, 'A cancelled event cannot be reopened.')

      const festival = await Festival.findOne({ profileId: 'P20' }).session(session)
      if (!festival) throw httpError(409, 'The festival is not configured.')
      if (festival.clock >= event.opening) throw httpError(409, 'Events may only be published or unpublished before opening.')
      if (event.published === req.body.published) {
        changedId = event._id
        return
      }

      const candidate = { ...event.toObject(), published: req.body.published }
      if (candidate.published) {
        const existing = await Event.find({ published: true }).session(session).lean()
        const validationError = validateEvent(candidate, festival, existing, event._id)
        if (validationError) throw httpError(409, validationError)
      }

      event.published = req.body.published
      await event.save({ session })
      await Festival.updateOne(
        { _id: festival._id },
        { $set: { datesLocked: festival.datesLocked || req.body.published }, $inc: { policyRevision: 1 } },
        { session }
      )
      changedId = event._id
    })

    const [event, festival] = await Promise.all([
      Event.findById(changedId).populate('ownerId', 'name').lean(),
      Festival.findOne({ profileId: 'P20' }).lean(),
    ])
    const [response] = await withStats([event], festival.clock)
    return res.status(200).json({ message: event.published ? 'Event published.' : 'Event unpublished.', event: response })
  } catch (error) {
    return next(error)
  } finally {
    await session.endSession()
  }
}

module.exports = { getCatalog, getDeadlines, getEvent, getOwnedEvents, getAdminEvents, getOwnedEventStats, createEvent, updateEvent, setPublication }
