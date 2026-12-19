const express = require('express')
const { getFestival, configureFestival, advanceClock, adminDashboard } = require('../Controller/festivalController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.get('/', getFestival)
router.put('/', authenticate, authorizeRoles('Admin'), idempotency, configureFestival)
router.patch('/clock', authenticate, authorizeRoles('Admin'), idempotency, advanceClock)
router.get('/dashboard', authenticate, authorizeRoles('Admin'), adminDashboard)

module.exports = router
