/**
 * Shared escrow-funding arithmetic.
 *
 * The fund-escrow button must not fire a request that is guaranteed to be
 * rejected ("Insufficient wallet balance.") — the buyer should be told the
 * exact shortfall and pointed at the wallet instead.
 */
export function getEscrowFundingState(walletBalance, escrowAmount) {
  const balance = Number(walletBalance ?? 0)
  const amount = Number(escrowAmount ?? 0)
  const safeBalance = Number.isFinite(balance) ? balance : 0
  const safeAmount = Number.isFinite(amount) ? amount : 0
  const shortfall = Math.max(0, safeAmount - safeBalance)

  return {
    balance: safeBalance,
    amount: safeAmount,
    shortfall,
    canFund: safeAmount > 0 && safeBalance >= safeAmount,
  }
}
