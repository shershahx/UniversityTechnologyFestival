const mongoose = require('mongoose')

const venueSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  seats: { type: Number, required: true, min: 1, validate: Number.isInteger },
}, { timestamps: true })

module.exports = mongoose.model('Venue', venueSchema)
