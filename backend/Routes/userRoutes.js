const express = require('express')
const { getMyProfile, updateMyProfile, listUsers, createUser } = require('../Controller/userController')
const { listJudges } = require('../Controller/scheduleController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/me', authenticate, getMyProfile)
router.put('/me', authenticate, authorizeRoles('Participant'), updateMyProfile)
router.get('/judges', authenticate, authorizeRoles('Organizer'), listJudges)
router.get('/', authenticate, authorizeRoles('Admin'), listUsers)
router.post('/', authenticate, authorizeRoles('Admin'), createUser)

module.exports = router
