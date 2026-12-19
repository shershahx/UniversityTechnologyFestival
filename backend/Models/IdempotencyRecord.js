const mongoose = require('mongoose')

const idempotencyRecordSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, maxlength: 200 },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  method: { type: String, required: true, uppercase: true },
  route: { type: String, required: true },
  scope: { type: String, required: true, unique: true, immutable: true },
  requestFingerprint: { type: String, required: true, immutable: true },
  status: { type: String, enum: ['pending', 'completed'], default: 'pending' },
  responseStatus: { type: Number, default: null },
  responsePayload: { type: mongoose.Schema.Types.Mixed, default: null },
  completedAt: { type: Date, default: null },
}, { timestamps: true })

idempotencyRecordSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 })

module.exports = mongoose.model('IdempotencyRecord', idempotencyRecordSchema)
