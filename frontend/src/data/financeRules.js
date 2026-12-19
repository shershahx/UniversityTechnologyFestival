// Invoice, discount and refund rules, mirroring backend/utils/financeRules.js.
// Invoice, discount and refund rules for Task 3 (P20). Pure functions only.

export function roundHalfUp(value) {
  return Math.floor(value + 0.5 + 1e-9)
}

export function windowTimeMs(value) {
  return new Date(`${value}:00+05:00`).getTime()
}

// The fee falls by 25% when confirmation occurs strictly before the midpoint
// of the registration window. The original confirmation time determines the
// amount due. The charge is rounded to the nearest rupee, halves up.
export function invoiceAmounts(fee, confirmedAt, opening, closing) {
  const midpoint = (windowTimeMs(opening) + windowTimeMs(closing)) / 2
  const confirmedMs = new Date(confirmedAt).getTime()
  const discounted = confirmedMs < midpoint
  const charge = discounted ? roundHalfUp(fee * 0.75) : fee
  return { originalFee: fee, discount: fee - charge, charge, discounted }
}

// Voluntary withdrawal: 60% of the verified payment, halves rounded up.
// Organizer withdrawal and cancellation: the full verified amount.
export function refundEntitlement(kind, verifiedAmount) {
  if (!verifiedAmount) return 0
  if (kind === 'voluntary') return roundHalfUp(verifiedAmount * 0.6)
  return verifiedAmount
}

