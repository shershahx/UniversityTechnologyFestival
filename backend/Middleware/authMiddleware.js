const User = require('../Models/User')
const { verifyAccessToken } = require('../utils/tokens')

async function readTokenUser(req) {
  const authorization = req.headers.authorization || ''
  const [scheme, token] = authorization.split(' ')
  if (scheme !== 'Bearer' || !token) return null

  const payload = verifyAccessToken(token)
  if (!payload.sub || !payload.role) return null

  const user = await User.findById(payload.sub).select('+tokenVersion').lean()
  if (!user || user.role !== payload.role || Number(user.tokenVersion || 0) !== Number(payload.ver || 0)) return null
  return { id: String(user._id), role: user.role, name: user.name }
}

async function authenticate(req, res, next) {
  try {
    const user = await readTokenUser(req)
    if (!user) return res.status(401).json({ message: 'A valid sign-in token is required.' })
    req.user = user
    return next()
  } catch (_error) {
    return res.status(401).json({ message: 'The sign-in token is invalid or expired.' })
  }
}

async function optionalAuthenticate(req, res, next) {
  if (!req.headers.authorization) return next()
  try {
    const user = await readTokenUser(req)
    if (!user) return res.status(401).json({ message: 'The sign-in token is invalid or expired.' })
    req.user = user
    return next()
  } catch (_error) {
    return res.status(401).json({ message: 'The sign-in token is invalid or expired.' })
  }
}

module.exports = { authenticate, optionalAuthenticate }
