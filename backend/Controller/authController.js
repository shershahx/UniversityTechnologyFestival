const bcrypt = require('bcryptjs')
const User = require('../Models/User')
const { signAccessToken } = require('../utils/tokens')
const { DIVISIONS, normalizeEmail, validEmail } = require('../utils/festivalRules')
const { httpError } = require('../utils/httpError')

async function registerParticipant(req, res, next) {
  try {
    const { name, email, password, university, division } = req.body
    const normalizedEmail = normalizeEmail(email)
    if (typeof name !== 'string' || !name.trim() || typeof university !== 'string' || !university.trim() || typeof password !== 'string' || !password) {
      throw httpError(400, 'Name, email, password, university and academic division are required.')
    }
    if (!validEmail(normalizedEmail)) throw httpError(400, 'Enter a valid email address.')
    if (!DIVISIONS.includes(division)) throw httpError(400, 'Academic division must be A, B or C.')

    const passwordHash = await bcrypt.hash(password, 12)
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: passwordHash,
      university: university.trim(),
      division,
      role: 'Participant',
    })
    const accessToken = signAccessToken(user)
    return res.status(201).json({ message: 'Registration successful.', accessToken, user: user.toJSON() })
  } catch (error) {
    if (error.code === 11000) return next(httpError(409, 'An account with this email already exists.'))
    return next(error)
  }
}

async function signIn(req, res, next) {
  try {
    const normalizedEmail = normalizeEmail(req.body.email)
    const { password } = req.body
    if (!validEmail(normalizedEmail) || typeof password !== 'string' || !password) {
      throw httpError(400, 'A valid email and password are required.')
    }

    const user = await User.findOne({ email: normalizedEmail }).select('+password +tokenVersion')
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw httpError(401, 'Email or password is incorrect.')
    }

    return res.status(200).json({
      message: 'Sign in successful.',
      accessToken: signAccessToken(user),
      user: user.toJSON(),
    })
  } catch (error) {
    return next(error)
  }
}

async function signOut(req, res, next) {
  try {
    await User.updateOne({ _id: req.user.id }, { $inc: { tokenVersion: 1 } })
    return res.status(200).json({ message: 'Sign out successful.' })
  } catch (error) {
    return next(error)
  }
}

async function currentUser(req, res, next) {
  try {
    const user = await User.findById(req.user.id)
    if (!user) throw httpError(404, 'Account not found.')
    return res.status(200).json({ user: user.toJSON() })
  } catch (error) {
    return next(error)
  }
}

module.exports = { registerParticipant, signIn, signOut, currentUser }
