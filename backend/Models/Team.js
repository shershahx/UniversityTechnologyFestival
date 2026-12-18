const mongoose = require('mongoose')

const teamSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, immutable: true, uppercase: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  locked: { type: Boolean, default: false, required: true },
  activeEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', default: null },
}, { timestamps: true })

teamSchema.index({ eventId: 1, captainId: 1 })
teamSchema.index({ memberIds: 1, eventId: 1 })

module.exports = mongoose.model('Team', teamSchema)
