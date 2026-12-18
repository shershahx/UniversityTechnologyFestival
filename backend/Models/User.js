const mongoose = require('mongoose')
const { USER_ROLES, DIVISIONS } = require('../utils/festivalRules')

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: USER_ROLES, required: true },
  university: { type: String, required: true, trim: true, maxlength: 160 },
  division: { type: String, enum: ['', ...DIVISIONS], default: '' },
  tokenVersion: { type: Number, default: 0, select: false },
}, { timestamps: true, toJSON: { transform: (_doc, ret) => {
  ret.id = String(ret._id)
  delete ret._id
  delete ret.__v
  delete ret.password
  delete ret.tokenVersion
  return ret
} } })

module.exports = mongoose.model('User', userSchema)
