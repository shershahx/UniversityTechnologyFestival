const mongoose = require('mongoose')

// One refund installment. Transaction IDs are distinct across the festival;
// reuse for a different operation is rejected.
const refundInstallmentSchema = new mongoose.Schema({
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true, immutable: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, immutable: true },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  payerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  transactionId: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  transactionNormalized: { type: String, required: true, unique: true, immutable: true },
  amount: { type: Number, required: true, min: 1, immutable: true },
  paidAt: { type: Date, required: true, immutable: true },
  paidById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

refundInstallmentSchema.index({ entryId: 1 })
refundInstallmentSchema.index({ eventId: 1 })

module.exports = mongoose.model('RefundInstallment', refundInstallmentSchema)
