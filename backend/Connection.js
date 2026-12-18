const mongoose = require('mongoose')

async function connectDB() {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI
  if (!mongoUri) throw new Error('Set MONGODB_URI (or MONGO_URI) in the backend environment.')

  await mongoose.connect(mongoUri)
  console.log('MongoDB connected successfully.')
  return mongoose.connection
}

module.exports = connectDB
