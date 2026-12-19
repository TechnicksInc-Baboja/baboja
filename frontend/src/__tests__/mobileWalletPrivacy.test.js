import { describe, expect, it } from 'vitest'
import { maskBankAccountNumber } from '../../../mobile/src/utils/wallet.js'

describe('mobile wallet privacy', () => {
  it('masks bank account numbers while preserving the last four digits', () => {
    expect(maskBankAccountNumber('0123456789')).toBe('****6789')
    expect(maskBankAccountNumber('0123-456-789')).toBe('****6789')
    expect(maskBankAccountNumber('')).toBe('')
  })
})
