// Regression: the admin dispute page used to show Release/Refund/Partial
// Refund/Escalate for every open dispute, even when the escrow had
// already been refunded or released from the Escrow admin page. Those clicks
// always failed with "Escrow status ... does not allow this action."
import { describe, it, expect } from 'vitest'

import { isEscrowActionable } from '../utils/disputeActions'

describe('isEscrowActionable', () => {
  it.each(['disputed', 'under_review'])('allows actions for %s', (status) => {
    expect(isEscrowActionable(status)).toBe(true)
  })

  it.each([
    'refunded',
    'released',
    'settled',
    'cancelled',
    'funded',
    'locked',
    'pending',
    'verified',
    'verification_pending',
    '',
    null,
    undefined,
  ])('hides actions for %s', (status) => {
    expect(isEscrowActionable(status)).toBe(false)
  })
})
