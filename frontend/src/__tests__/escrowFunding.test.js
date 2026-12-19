// Escrow funding guard — the Fund button must not fire when the wallet
// cannot cover the escrow; the UI shows the exact shortfall instead.
import { describe, it, expect } from 'vitest'

import { getEscrowFundingState } from '../utils/escrowFunding'

describe('getEscrowFundingState', () => {
  it('reports the shortfall when the wallet cannot cover escrow', () => {
    const state = getEscrowFundingState('0.00', '65000000.00')
    expect(state.canFund).toBe(false)
    expect(state.balance).toBe(0)
    expect(state.amount).toBe(65000000)
    expect(state.shortfall).toBe(65000000)
  })

  it('allows funding with an exact balance', () => {
    const state = getEscrowFundingState('1250.00', '1250.00')
    expect(state.canFund).toBe(true)
    expect(state.shortfall).toBe(0)
  })

  it('allows funding when the balance exceeds the escrow', () => {
    const state = getEscrowFundingState('2000', '375.50')
    expect(state.canFund).toBe(true)
    expect(state.shortfall).toBe(0)
  })

  it('handles missing values without producing NaN', () => {
    const state = getEscrowFundingState(null, undefined)
    expect(state.canFund).toBe(false)
    expect(state.shortfall).toBe(0)
  })
})
