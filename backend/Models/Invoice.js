const mongoose = require('mongoose')

// One invoice per confirmed entry. Amounts are fixed at confirmation from
// the original confirmation time; refunds replace the entitlement without
// rewriting the charge history.
const invoiceSchema = new mongoose.Schema({
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true, unique: true, immutable: true },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  originalFee: { type: Number, required: true, min: 0, immutable: true },
  discount: { type: Number, required: true, min: 0, immutable: true },
  charge: { type: Number, required: true, min: 0, immutable: true },
  confirmedAt: { type: Date, required: true, immutable: true },
  voidedAt: { type: Date, default: null },
  refundEntitlement: { type: Number, default: 0, min: 0 },
  refundKind: { type: String, enum: ['', 'voluntary', 'organizer', 'cancellation'], default: '' },
}, { timestamps: true })

invoiceSchema.index({ eventId: 1 })

module.exports = mongoose.model('Invoice', invoiceSchema)
