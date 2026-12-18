const jwt = require('jsonwebtoken')

function signAccessToken(user) {
  if (!process.env.ACCESS_TOKEN_SECRET) throw new Error('ACCESS_TOKEN_SECRET is not configured.')
  return jwt.sign(
    { role: user.role, ver: user.tokenVersion || 0 },
    process.env.ACCESS_TOKEN_SECRET,
    { algorithm: 'HS256', expiresIn: '12h', subject: String(user._id) }
  )
}

function verifyAccessToken(token) {
  if (!process.env.ACCESS_TOKEN_SECRET) throw new Error('ACCESS_TOKEN_SECRET is not configured.')
  return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, { algorithms: ['HS256'] })
}

module.exports = { signAccessToken, verifyAccessToken }
