const express = require('express')
const { listVenues, createVenue, updateVenue } = require('../Controller/venueController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/', listVenues)
router.post('/', authenticate, authorizeRoles('Admin'), createVenue)
router.put('/:venueId', authenticate, authorizeRoles('Admin'), updateVenue)

module.exports = router
