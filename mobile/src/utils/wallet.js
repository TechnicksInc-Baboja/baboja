// Wallet presentation helpers shared by the wallet screen and its rows.
//
// The backend stores every transaction amount as a positive Decimal string
// (`Transaction.amount` has a 0.01 minimum). Direction therefore comes from the
// transaction type, never from the sign of `amount`. These helpers keep that
// mapping in one place so the list, the detail modal and future wallet screens
// cannot disagree.

export const WALLET_TRANSACTION_TYPES = {
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  escrow_lock: 'Escrow payment',
  escrow_release: 'Escrow release',
  refund: 'Refund',
  commission: 'Commission',
  admin_credit: 'Admin credit',
  admin_debit: 'Admin debit',
  contact_fee_debit: 'Contact fee',
  contact_fee_credit: 'Contact fee received',
  reel_fee_debit: 'Reel fee',
  reel_fee_credit: 'Reel fee received',
}

// Types that take money out of the user's wallet. Everything else is a credit.
const DEBIT_TRANSACTION_TYPES = new Set([
  'withdrawal',
  'escrow_lock',
  'commission',
  'admin_debit',
  'contact_fee_debit',
  'reel_fee_debit',
])

export const WALLET_OVERVIEW_RANGES = [
  { key: '1M', days: 30 },
  { key: '3M', days: 90 },
  { key: '6M', days: 180 },
  { key: '1Y', days: 365 },
  { key: 'ALL', days: null },
]

export const WALLET_STATUSES = {
  active: { label: 'Active', message: null },
  locked: {
    label: 'Wallet locked',
    message:
      'Withdrawals are unavailable while your wallet is locked. Contact support to unlock it.',
  },
  frozen: {
    label: 'Wallet frozen',
    message:
      'Withdrawals are unavailable while your wallet is frozen. Contact support to unfreeze it.',
  },
  withdrawals_suspended: {
    label: 'Withdrawals suspended',
    message:
      'Withdrawals are temporarily suspended on your account. Deposits and wallet payments still work.',
  },
}

export function isDebitTransaction(type) {
  return DEBIT_TRANSACTION_TYPES.has(String(type ?? '').toLowerCase())
}

export function walletTransactionAffectsBalance(tx) {
  const status = String(tx?.status ?? '').toLowerCase()
  const type = String(tx?.type ?? '').toLowerCase()
  return status === 'completed' || (type === 'withdrawal' && status === 'pending')
}

export function walletTransactionSignedAmount(tx) {
  const amount = Number(tx?.amount)
  if (!Number.isFinite(amount)) return 0
  return isDebitTransaction(tx?.type) ? -amount : amount
}

// Chart arithmetic is presentational only; the backend remains authoritative.
export function buildWalletOverview(transactions = [], balance = '0', rangeKey = '1M') {
  const currentBalance = Number(balance)
  const safeBalance = Number.isFinite(currentBalance) ? currentBalance : 0
  const range = WALLET_OVERVIEW_RANGES.find((item) => item.key === rangeKey) ?? WALLET_OVERVIEW_RANGES[0]
  const cutoff = range.days ? Date.now() - range.days * 86400000 : null
  const filtered = transactions
    .filter(walletTransactionAffectsBalance)
    .filter((tx) => cutoff === null || new Date(tx.created_at).getTime() >= cutoff)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  const net = filtered.reduce((sum, tx) => sum + walletTransactionSignedAmount(tx), 0)
  const startBalance = safeBalance - net
  const change = filtered.length && startBalance > 0 ? (net / startBalance) * 100 : null
  let runningBalance = startBalance
  const series = [
    { value: runningBalance },
    ...filtered.map((tx) => {
      runningBalance += walletTransactionSignedAmount(tx)
      return { ...tx, value: runningBalance }
    }),
  ]
  return { transactions: filtered, net, startBalance, change, series }
}

export function walletTransactionLabel(tx) {
  if (tx?.description) return tx.description
  const type = String(tx?.type ?? '').toLowerCase()
  if (WALLET_TRANSACTION_TYPES[type]) return WALLET_TRANSACTION_TYPES[type]
  if (!type) return 'Transaction'
  return type.replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase())
}

export function walletTransactionStatusLabel(status) {
  const value = String(status ?? '').toLowerCase()
  if (!value) return 'Unknown'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function walletStatusInfo(status) {
  const value = String(status ?? '').toLowerCase()
  if (WALLET_STATUSES[value]) return WALLET_STATUSES[value]
  if (!value) return { label: 'Unknown', message: null }
  return {
    label: walletTransactionStatusLabel(value),
    message: 'Withdrawals may be unavailable on this wallet.',
  }
}

export function canWithdrawFromWallet(wallet) {
  const status = String(wallet?.status ?? '').toLowerCase()
  // A missing status (older API response) must not disable withdrawals.
  return !status || status === 'active'
}

/**
 * The newest pending deposit in transaction history. Used to recover a
 * Paystack checkout after the app was closed: the deposit stays `pending`
 * server-side until Paystack settles it, so the screen can offer verification
 * again without creating a second deposit.
 */
export function findPendingDeposit(transactions = []) {
  return (
    transactions.find(
      (tx) =>
        String(tx?.type ?? '').toLowerCase() === 'deposit' &&
        String(tx?.status ?? '').toLowerCase() === 'pending' &&
        Boolean(tx?.reference)
    ) || null
  )
}

export function maskBankAccountNumber(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits ? `****${digits.slice(-4)}` : ''
}
