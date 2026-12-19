const Event = require('../Models/Event')
const Venue = require('../Models/Venue')
const { withEntryTransaction } = require('../utils/entryService')
const { seatsRequired } = require('../utils/scheduleRules')
const { httpError } = require('../utils/httpError')

function responseVenue(venue) {
  return { id: String(venue._id), code: venue.code, name: venue.name, seats: venue.seats }
}

async function listVenues(req, res, next) {
  try {
    const venues = await Venue.find().sort({ code: 1 }).lean()
    return res.status(200).json({ venues: venues.map(responseVenue), count: venues.length })
  } catch (error) {
    return next(error)
  }
}

function venueValues(body) {
  const code = String(body.code || '').trim().toUpperCase()
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const seats = Number(body.seats)
  if (!code) throw httpError(400, 'A venue code is required.')
  if (!name) throw httpError(400, 'A venue name is required.')
  if (!Number.isInteger(seats) || seats < 1) {
    throw httpError(400, 'Seat count must be a positive whole number.')
  }
  return { code, name, seats }
}

async function createVenue(req, res, next) {
  try {
    const values = venueValues(req.body)
    const venue = await withEntryTransaction(async ({ session }) => {
      const existing = await Venue.findOne({ code: values.code }).session(session)
      if (existing) throw httpError(409, `Venue code ${values.code} is already in use.`)
      const [created] = await Venue.create([values], { session })
      return created
    })
    return res.status(201).json({ message: `Venue ${venue.code} created.`, venue: responseVenue(venue) })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'That venue code is already in use.'))
    return next(error)
  }
}

async function updateVenue(req, res, next) {
  try {
    const values = venueValues(req.body)
    const venue = await withEntryTransaction(async ({ session }) => {
      const record = await Venue.findById(req.params.venueId).session(session)
      if (!record) throw httpError(404, 'Venue not found.')
      const clash = await Venue.findOne({ code: values.code, _id: { $ne: record._id } }).session(session)
      if (clash) throw httpError(409, `Venue code ${values.code} is already in use.`)
      // A capacity reduction must preserve every existing allocation.
      if (values.seats < record.seats) {
        const allocated = await Event.find({
          'allocation.venueId': record._id,
          cancelledAt: null,
        }).session(session).lean()
        const broken = allocated.find((event) => seatsRequired(event) > values.seats)
        if (broken) {
          throw httpError(409, `Seat reduction would break the existing allocation of ${broken.code}, which needs ${seatsRequired(broken)} seats.`)
        }
      }
      record.code = values.code
      record.name = values.name
      record.seats = values.seats
      await record.save({ session })
      // Keep the denormalized venue code on allocations current.
      await Event.updateMany(
        { 'allocation.venueId': record._id },
        { $set: { 'allocation.venueCode': record.code } },
        { session }
      )
      return record
    })
    return res.status(200).json({ message: `Venue ${venue.code} saved.`, venue: responseVenue(venue) })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'That venue code is already in use.'))
    return next(error)
  }
}

module.exports = { listVenues, createVenue, updateVenue, responseVenue }
