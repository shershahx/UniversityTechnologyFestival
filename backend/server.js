require('dotenv').config()

const express = require('express')
const cors = require('cors')
const connectDB = require('./Connection')
const authRoutes = require('./Routes/authRoutes')
const eventRoutes = require('./Routes/eventRoutes')
const festivalRoutes = require('./Routes/festivalRoutes')
const entryRoutes = require('./Routes/entryRoutes')
const invitationRoutes = require('./Routes/invitationRoutes')
const noticeRoutes = require('./Routes/noticeRoutes')
const teamRoutes = require('./Routes/teamRoutes')
const venueRoutes = require('./Routes/venueRoutes')
const judgeRoutes = require('./Routes/judgeRoutes')
const adminRoutes = require('./Routes/adminRoutes')
const userRoutes = require('./Routes/userRoutes')

const app = express()
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.disable('x-powered-by')
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true)
    return callback(new Error('This origin is not allowed by the API CORS policy.'))
  },
}))
app.use(express.json({ limit: '100kb' }))

app.get('/', (_req, res) => res.status(200).json({ message: 'University Technology Festival API is running.' }))
app.get('/api/health', (_req, res) => res.status(200).json({ status: 'ok' }))
app.use('/api/auth', authRoutes)
app.use('/api/events', eventRoutes)
app.use('/api/festival', festivalRoutes)
app.use('/api/entries', entryRoutes)
app.use('/api/invitations', invitationRoutes)
app.use('/api/notices', noticeRoutes)
app.use('/api/teams', teamRoutes)
app.use('/api/venues', venueRoutes)
app.use('/api/judge', judgeRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/users', userRoutes)

app.use((_req, res) => res.status(404).json({ message: 'API route not found.' }))
app.use((error, _req, res, _next) => {
  if (res.headersSent) return
  if (error.name === 'ValidationError') {
    const message = Object.values(error.errors).map((item) => item.message).join(' ')
    return res.status(400).json({ message })
  }
  if (error.name === 'CastError') return res.status(400).json({ message: 'The supplied record identifier is invalid.' })
  if (error.code === 11000) return res.status(409).json({ message: 'A record with that unique value already exists.' })
  const status = Number.isInteger(error.status) ? error.status : 500
  if (status >= 500) console.error('API error:', error.message)
  return res.status(status).json({ message: status >= 500 ? 'The request could not be completed.' : error.message })
})

async function startServer() {
  await connectDB()
  const port = Number(process.env.PORT || 3000)
  app.listen(port, () => console.log(`Server running on port ${port}.`))
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Server startup failed:', error.message)
    process.exitCode = 1
  })
}

module.exports = { app, startServer }
