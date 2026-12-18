const express = require('express')
const {
  getCatalog,
  getDeadlines,
  getEvent,
  getOwnedEvents,
  getAdminEvents,
  getOwnedEventStats,
  createEvent,
  updateEvent,
  setPublication,
} = require('../Controller/eventController')
const { getEventClaims } = require('../Controller/entryController')
const { authenticate, optionalAuthenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/deadlines', getDeadlines)
router.get('/mine/stats', authenticate, authorizeRoles('Organizer'), getOwnedEventStats)
router.get('/admin', authenticate, authorizeRoles('Admin'), getAdminEvents)
router.get('/mine', authenticate, authorizeRoles('Organizer'), getOwnedEvents)
router.get('/', getCatalog)
router.get('/:code/claims', authenticate, authorizeRoles('Organizer'), getEventClaims)
router.get('/:code', optionalAuthenticate, getEvent)
router.post('/', authenticate, authorizeRoles('Organizer'), createEvent)
router.put('/:code', authenticate, authorizeRoles('Organizer'), updateEvent)
router.patch('/:code/publication', authenticate, authorizeRoles('Organizer'), setPublication)

module.exports = router
