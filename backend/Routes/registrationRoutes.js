const express = require('express')
const { registerForEvent, getMyRegistrations } = require('../Controller/registrationController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/mine', authenticate, authorizeRoles('Participant'), getMyRegistrations)
router.post('/:code', authenticate, authorizeRoles('Participant'), registerForEvent)

module.exports = router
