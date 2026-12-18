const mongoose = require('mongoose')

const INVITATION_STATUSES = ['pending', 'accepted', 'declined', 'revoked', 'expired']

// Times are festival-clock times: the festival clock governs all activity.
const invitationSchema = new mongoose.Schema({
  teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, immutable: true },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, immutable: true, uppercase: true, trim: true },
  teamName: { type: String, required: true, trim: true, maxlength: 120 },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  senderName: { type: String, required: true, trim: true, maxlength: 120 },
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  recipientName: { type: String, required: true, trim: true, maxlength: 120 },
  recipientEmail: { type: String, required: true, trim: true, lowercase: true },
  status: { type: String, enum: INVITATION_STATUSES, default: 'pending', required: true },
  createdAt: { type: Date, required: true, immutable: true },
  resolvedAt: { type: Date, default: null },
})

// A team cannot have two outstanding invitations for the same person.
invitationSchema.index(
  { teamId: 1, recipientId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
)
invitationSchema.index({ recipientId: 1, status: 1 })
invitationSchema.index({ senderId: 1 })
invitationSchema.index({ eventId: 1, status: 1 })

module.exports = mongoose.model('Invitation', invitationSchema)
module.exports.INVITATION_STATUSES = INVITATION_STATUSES
