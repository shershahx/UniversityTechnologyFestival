const mongoose = require('mongoose')

const NOTICE_TYPES = [
  'invitation_received',
  'invitation_revoked',
  'invitation_accepted',
  'invitation_declined',
  'entry_confirmed',
  'entry_waiting',
  'entry_promoted',
  'entry_withdrawn',
  'entry_expired',
  'event_scheduled',
  'event_moved',
  'event_cancelled',
  'results_published',
  'appeal_ruled',
]

// Times are festival-clock times: the festival clock governs all activity.
const noticeSchema = new mongoose.Schema({
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  type: { type: String, enum: NOTICE_TYPES, required: true, immutable: true },
  eventCode: { type: String, default: '', uppercase: true, trim: true },
  teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  teamName: { type: String, default: '', trim: true, maxlength: 120 },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', default: null },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  reason: { type: String, default: '', trim: true, maxlength: 500 },
  createdAt: { type: Date, required: true, immutable: true },
  readAt: { type: Date, default: null },
})

noticeSchema.index({ recipientId: 1, createdAt: -1, _id: -1 })
noticeSchema.index({ recipientId: 1, readAt: 1 })

module.exports = mongoose.model('Notice', noticeSchema)
module.exports.NOTICE_TYPES = NOTICE_TYPES
