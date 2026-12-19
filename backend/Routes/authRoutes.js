const express = require('express')
const { registerParticipant, signIn, signOut, currentUser } = require('../Controller/authController')
const { authenticate } = require('../Middleware/authMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.post('/register', registerParticipant)
router.post('/login', signIn)
router.post('/logout', authenticate, idempotency, signOut)
router.get('/me', authenticate, currentUser)

module.exports = router
