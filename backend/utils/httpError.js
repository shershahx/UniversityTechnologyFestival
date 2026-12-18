function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

module.exports = { httpError, escapeRegex }
