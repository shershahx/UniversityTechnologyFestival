const mongoose = require('mongoose')

const AUDIT_CATEGORIES = ['allocation', 'payment', 'cancellation', 'ruling', 'attendance', 'judging']

// Administrator trace of allocations, payments, cancellations and rulings,
// with actor, festival time and before-and-after values. Automated actions
// are identified as System (actorId null).
const auditLogSchema = new mongoose.Schema({
  category: { type: String, enum: AUDIT_CATEGORIES, required: true, immutable: true },
  action: { type: String, required: true, trim: true, maxlength: 80, immutable: true },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', default: null },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  actorName: { type: String, required: true, trim: true, maxlength: 120 },
  at: { type: Date, required: true, immutable: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true })

auditLogSchema.index({ eventCode: 1, category: 1, at: 1 })
auditLogSchema.index({ category: 1, at: 1 })

module.exports = mongoose.model('AuditLog', auditLogSchema)
module.exports.AUDIT_CATEGORIES = AUDIT_CATEGORIES
