const bcrypt = require('bcryptjs')
const User = require('../Models/User')
const { USER_ROLES, normalizeEmail, validEmail } = require('../utils/festivalRules')
const { escapeRegex, httpError } = require('../utils/httpError')

async function getMyProfile(req, res, next) {
  try {
    const user = await User.findById(req.user.id)
    if (!user) throw httpError(404, 'Account not found.')
    return res.status(200).json({ user: user.toJSON() })
  } catch (error) {
    return next(error)
  }
}

async function updateMyProfile(req, res, next) {
  try {
    const { name, university } = req.body
    if (typeof name !== 'string' || !name.trim() || typeof university !== 'string' || !university.trim()) {
      throw httpError(400, 'Name and university are required.')
    }
    const user = await User.findOneAndUpdate(
      { _id: req.user.id, role: 'Participant' },
      { $set: { name: name.trim(), university: university.trim() } },
      { new: true, runValidators: true }
    )
    if (!user) throw httpError(404, 'Participant account not found.')
    return res.status(200).json({ message: 'Profile saved.', user: user.toJSON() })
  } catch (error) {
    return next(error)
  }
}

async function listUsers(req, res, next) {
  try {
    const { search = '', role = '' } = req.query
    if (role && !USER_ROLES.includes(role)) throw httpError(400, 'Choose a valid account role.')
    const filter = {}
    if (role) filter.role = role
    const query = String(search).trim()
    if (query) {
      const match = new RegExp(escapeRegex(query), 'i')
      filter.$or = [{ name: match }, { email: match }]
    }
    const users = await User.find(filter).sort({ name: 1, _id: 1 })
    return res.status(200).json({ users: users.map((user) => user.toJSON()), count: users.length })
  } catch (error) {
    return next(error)
  }
}

async function createUser(req, res, next) {
  try {
    const { name, email, password, role, university, division = '' } = req.body
    const normalizedEmail = normalizeEmail(email)
    if (typeof name !== 'string' || !name.trim() || !validEmail(normalizedEmail) || typeof password !== 'string' || !password || typeof university !== 'string' || !university.trim()) {
      throw httpError(400, 'Name, valid email, password and university are required.')
    }
    if (!['Organizer', 'Judge'].includes(role)) {
      throw httpError(400, 'Administrators can create Organizer and Judge accounts only.')
    }
    if (division && !['A', 'B', 'C'].includes(division)) throw httpError(400, 'Academic division must be A, B or C.')

    const passwordHash = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: passwordHash,
      role,
      university: university.trim(),
      division,
    })
    return res.status(201).json({ message: `${role} account created.`, user: user.toJSON() })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'An account with this email already exists.'))
    return next(error)
  }
}

module.exports = { getMyProfile, updateMyProfile, listUsers, createUser }
