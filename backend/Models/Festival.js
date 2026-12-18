const mongoose = require('mongoose')

const festivalSchema = new mongoose.Schema({
  profileId: { type: String, default: 'P20', unique: true, immutable: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  firstDate: { type: String, required: true },
  clock: { type: String, required: true },
  datesLocked: { type: Boolean, default: false },
  policyRevision: { type: Number, default: 0 },
  entrySequence: { type: Number, default: 0 },
}, { timestamps: true, toJSON: { transform: (_doc, ret) => {
  delete ret._id
  delete ret.__v
  delete ret.policyRevision
  delete ret.entrySequence
  return ret
} } })

module.exports = mongoose.model('Festival', festivalSchema)
