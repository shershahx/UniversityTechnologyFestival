const mongoose = require('mongoose')

const rankingRowSchema = new mongoose.Schema({
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  teamName: { type: String, default: '', trim: true, maxlength: 120 },
  captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  rank: { type: Number, required: true, min: 1 },
  averages: {
    design: { type: Number, required: true },
    execution: { type: Number, required: true },
    impact: { type: Number, required: true },
  },
  total: { type: Number, required: true },
}, { _id: false })

// One immutable published ranking version. The first publication starts the
// appeal window; each accepted appeal publishes one new version.
const resultPublicationSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  version: { type: Number, required: true, min: 1, immutable: true },
  publishedAt: { type: Date, required: true, immutable: true },
  publishedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  rankings: { type: [rankingRowSchema], required: true },
}, { timestamps: true })

resultPublicationSchema.index({ eventId: 1, version: 1 }, { unique: true })

module.exports = mongoose.model('ResultPublication', resultPublicationSchema)
