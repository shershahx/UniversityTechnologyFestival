const mongoose = require('mongoose')
const { EVENT_FORMATS } = require('../utils/festivalRules')

const allocationSchema = new mongoose.Schema({
  venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', required: true },
  venueCode: { type: String, required: true, uppercase: true, trim: true },
  day: { type: String, required: true },
  start: { type: String, required: true },
  end: { type: String, required: true },
}, { _id: false })

const eventSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, immutable: true, uppercase: true, trim: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 10000 },
  format: { type: String, enum: EVENT_FORMATS, required: true },
  capacity: { type: Number, required: true, min: 1, max: 22, validate: Number.isInteger },
  fee: { type: Number, required: true, min: 0, max: 5500, validate: Number.isInteger },
  opening: { type: String, required: true },
  closing: { type: String, required: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  published: { type: Boolean, default: false, required: true },
  registeredCount: { type: Number, default: 0, min: 0 },
  // Task 3: program allocation. Null means published but unscheduled; an
  // allocated event may move but cannot revert to unscheduled.
  allocation: { type: allocationSchema, default: null },
  allocationVersion: { type: Number, default: 0 },
  judgeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  attendanceOpenedAt: { type: Date, default: null },
  attendanceFinalAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  cancelledById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  firstResultsPublishedAt: { type: Date, default: null },
}, { timestamps: true })

eventSchema.index({ published: 1, closing: 1, code: 1 })
eventSchema.index({ ownerId: 1, code: 1 })

module.exports = mongoose.model('Event', eventSchema)
