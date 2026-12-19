const mongoose = require('mongoose')

// The recorded captain of a ranked team may challenge one criterion once
// per competition. The administrator rules once, with reasons; acceptance
// certifies a replacement whole score for the disputed average.
const appealSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true, unique: true, immutable: true },
  teamName: { type: String, default: '', trim: true, maxlength: 120 },
  captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  criterion: { type: String, enum: ['design', 'execution', 'impact'], required: true, immutable: true },
  grounds: { type: String, required: true, trim: true, maxlength: 2000, immutable: true },
  submittedAt: { type: Date, required: true, immutable: true },
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', required: true },
  ruling: {
    type: new mongoose.Schema({
      byId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      at: { type: Date, required: true },
      reasons: { type: String, required: true, trim: true, maxlength: 2000 },
      certifiedScore: { type: Number, default: null, min: 0, max: 100, validate: Number.isInteger },
      rankingVersionReviewed: { type: Number, required: true },
      resultingPublicationVersion: { type: Number, default: null },
    }, { _id: false }),
    default: null,
  },
}, { timestamps: true })

appealSchema.index({ eventId: 1, status: 1 })

module.exports = mongoose.model('Appeal', appealSchema)
