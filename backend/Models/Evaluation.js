const mongoose = require('mongoose')

const scoresSchema = new mongoose.Schema({
  design: { type: Number, min: 0, max: 100, validate: Number.isInteger },
  execution: { type: Number, min: 0, max: 100, validate: Number.isInteger },
  impact: { type: Number, min: 0, max: 100, validate: Number.isInteger },
}, { _id: false })

// One judge's evaluation of one team. Drafts stay private to the author and
// never replace a submitted score; every submitted version is preserved.
const evaluationSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, uppercase: true, trim: true },
  entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true, immutable: true },
  judgeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  draftScores: { type: scoresSchema, default: null },
  draftUpdatedAt: { type: Date, default: null },
  submissions: {
    type: [new mongoose.Schema({
      scores: { type: scoresSchema, required: true },
      submittedAt: { type: Date, required: true },
    }, { _id: false })],
    default: [],
  },
}, { timestamps: true })

evaluationSchema.index({ eventId: 1, entryId: 1, judgeId: 1 }, { unique: true })
evaluationSchema.index({ judgeId: 1, eventId: 1 })

module.exports = mongoose.model('Evaluation', evaluationSchema)
