const mongoose = require('mongoose')
const { EVENT_FORMATS } = require('../utils/festivalRules')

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
}, { timestamps: true })

eventSchema.index({ published: 1, closing: 1, code: 1 })
eventSchema.index({ ownerId: 1, code: 1 })

module.exports = mongoose.model('Event', eventSchema)
