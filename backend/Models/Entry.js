const mongoose = require('mongoose')
const { DIVISIONS } = require('../utils/festivalRules')

const ENTRY_STATUSES = ['confirmed', 'waiting', 'withdrawn', 'expired']

const rosterMemberSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
}, { _id: false })

const entrySchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  eventCode: { type: String, required: true, immutable: true, uppercase: true, trim: true },
  format: { type: String, enum: ['Workshop', 'Competition'], required: true, immutable: true },
  teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null, immutable: true },
  teamName: { type: String, default: '', trim: true, maxlength: 120 },
  // The workshop entrant, or the captain recorded at submission for a team entry.
  captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  captainName: { type: String, required: true, trim: true, maxlength: 120 },
  // Division of the entrant / recorded captain at submission; drives waiting priority.
  division: { type: String, enum: DIVISIONS, required: true, immutable: true },
  roster: { type: [rosterMemberSchema], required: true },
  memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  status: { type: String, enum: ENTRY_STATUSES, required: true },
  submittedAt: { type: Date, required: true, immutable: true },
  // Monotonic submission order, so earlier requests win even within the same minute.
  sequence: { type: Number, required: true, unique: true, immutable: true },
  confirmedAt: { type: Date, default: null },
  withdrawnAt: { type: Date, default: null },
  withdrawnById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  withdrawalReason: { type: String, default: '', trim: true, maxlength: 500 },
  // Task 3: attendance decision per confirmed member, once attendance opens.
  attendance: {
    type: [new mongoose.Schema({
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      present: { type: Boolean, default: null },
    }, { _id: false })],
    default: [],
  },
}, { timestamps: true })

entrySchema.index({ eventId: 1, status: 1, sequence: 1 })
entrySchema.index({ memberIds: 1, status: 1 })
entrySchema.index({ teamId: 1, status: 1 })

module.exports = mongoose.model('Entry', entrySchema)
module.exports.ENTRY_STATUSES = ENTRY_STATUSES
