function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Your account is not allowed to perform this action.' })
    }
    return next()
  }
}

module.exports = authorizeRoles
