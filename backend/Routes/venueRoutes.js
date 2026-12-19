const express = require('express')
const { listVenues, createVenue, updateVenue } = require('../Controller/venueController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.get('/', listVenues)
router.post('/', authenticate, authorizeRoles('Admin'), idempotency, createVenue)
router.put('/:venueId', authenticate, authorizeRoles('Admin'), idempotency, updateVenue)

module.exports = router
