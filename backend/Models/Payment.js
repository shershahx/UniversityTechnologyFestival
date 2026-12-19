const mongoose = require('mongoose')

const PAYMENT_STATUSES = ['pending', 'verified', 'rejected', 'voided']

// Simulated payment for the entire outstanding balance. References are
// unique across the festival after trimming and ignoring case, even after
// rejection or voiding.
const paymentSchema = new mongoose.Schema({
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true, immutable: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, immutable: true },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  payerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  payerName: { type: String, required: true, trim: true, maxlength: 120 },
  reference: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  referenceNormalized: { type: String, required: true, unique: true, immutable: true },
  amount: { type: Number, required: true, min: 0, immutable: true },
  status: { type: String, enum: PAYMENT_STATUSES, default: 'pending', required: true },
  submittedAt: { type: Date, required: true, immutable: true },
  decidedAt: { type: Date, default: null },
  decidedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectionReason: { type: String, default: '', trim: true, maxlength: 500 },
  voidedReason: { type: String, enum: ['', 'withdrawal', 'cancellation'], default: '' },
}, { timestamps: true })

paymentSchema.index({ entryId: 1, status: 1 })
paymentSchema.index({ eventId: 1, status: 1 })

module.exports = mongoose.model('Payment', paymentSchema)
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES
