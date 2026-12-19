import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Wallet, ArrowDownLeft, Lock, CheckCircle, Undo2, Plus, X, RefreshCw, ArrowUpRight } from 'lucide-react'
import { walletService } from '../../services'
import { useApp } from '../../context/AppContext'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'

/* ── Money formatter that accepts DRF decimal strings or plain numbers ── */
function moneyParts(value) {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  if (!Number.isFinite(n)) return { negative: false, int: '0', dec: '00' }
  const negative = n < 0
  const [int, dec = '00'] = Math.abs(n).toFixed(2).split('.')
  return { negative, int: int.replace(/\B(?=(\d{3})+(?!\d))/g, ','), dec }
}

/* Transaction amounts are always stored positive; direction lives in `type`. */
const OUTFLOW_TYPES = new Set([
  'withdrawal',
  'escrow_lock',
  'admin_debit',
  'contact_fee_debit',
  'reel_fee_debit',
])

function isOutflow(type) {
  return OUTFLOW_TYPES.has(type)
}

function affectsWalletBalance(tx) {
  return tx.status === 'completed' || (tx.type === 'withdrawal' && tx.status === 'pending')
}

function signedAmount(tx) {
  const n = typeof tx.amount === 'number' ? tx.amount : Number.parseFloat(String(tx.amount ?? ''))
  if (!Number.isFinite(n)) return 0
  return isOutflow(tx.type) ? -Math.abs(n) : Math.abs(n)
}

function displayTxAmount(tx) {
  const { int, dec } = moneyParts(tx.amount)
  return `${isOutflow(tx.type) ? '-₦' : '+₦'}${int}.${dec}`
}

const OVERVIEW_RANGES = [
  { key: '1M', days: 30 },
  { key: '3M', days: 90 },
  { key: '6M', days: 180 },
  { key: '1Y', days: 365 },
  { key: 'ALL', days: null },
]

function displayBalance(value) {
  const { int, dec } = moneyParts(value)
  return `₦${int}.${dec}`
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  const now = new Date()
  const diffDays = Math.floor((now - d) / 86400000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })
}

function formatFullDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

/* ── Tx type icons ── */
const TX_ICONS = {
  deposit:       ArrowDownLeft,
  withdrawal:    ArrowUpRight,
  escrow_lock:   Lock,
  release:       CheckCircle,
  refund:        Undo2,
}

const TX_ICON_COLORS = {
  deposit:       { bg: '#F0FDF4', color: '#16A34A' },
  withdrawal:    { bg: '#FEF2F2', color: '#DC2626' },
  escrow_lock:   { bg: '#FFF0EB', color: '#FF6B35' },
  release:       { bg: '#EFF6FF', color: '#2563EB' },
  refund:        { bg: '#FAF5FF', color: '#7C3AED' },
}

const AMOUNT_CHIPS = [
  { label: '₦100',  value: '100.00' },
  { label: '₦250',  value: '250.00' },
  { label: '₦500',  value: '500.00' },
  { label: '₦1,000', value: '1000.00' },
  { label: 'Custom', value: '' },
]

const NIGERIAN_BANKS = [
  { code: '044', name: 'Access Bank' },
  { code: '035', name: 'Wema Bank (ALAT)' },
  { code: '023', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '030', name: 'Heritage Bank' },
  { code: '301', name: 'Jaiz Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '076', name: 'Polaris Bank' },
  { code: '104', name: 'PremiumTrust Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '125', name: 'Rubies MFB' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '068', name: 'Standard Chartered Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '100', name: 'Suntrust Bank' },
  { code: '302', name: 'TAJ Bank' },
  { code: '102', name: 'Titan Trust Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '215', name: 'Unity Bank' },
  { code: '110', name: 'VFD Microfinance Bank' },
  { code: '057', name: 'Zenith Bank' },
]

/* ── Transaction detail modal ── */
function TxDetailModal({ tx, onClose }) {
  if (!tx) return null
  const Icon = TX_ICONS[tx.type] || ArrowDownLeft
  const iconStyle = TX_ICON_COLORS[tx.type] ?? { bg: 'var(--gray-100)', color: 'var(--gray-600)' }
  const isNegative = isOutflow(tx.type)
  return (
    <div className="tx-detail-overlay" onClick={onClose}>
      <div className="tx-detail-modal" onClick={(e) => e.stopPropagation()}>
        <button className="tx-detail-close" onClick={onClose}><X size={18} /></button>
        <div className="tx-detail-header">
          <div className="tx-detail-icon" style={{ background: iconStyle.bg, color: iconStyle.color }}>
            <Icon size={20} />
          </div>
          <div>
            <div className="tx-detail-title">{tx.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</div>
            <div className="tx-detail-time">{formatFullDate(tx.created_at)}</div>
          </div>
        </div>
        <div className="tx-detail-amount">
          <span className={isNegative ? 'wlt-tx-amount--negative' : 'wlt-tx-amount--positive'}>
            {displayTxAmount(tx)}
          </span>
        </div>
        <div className="tx-detail-body">
          <div className="tx-detail-row">
            <span className="tx-detail-label">Transaction ID</span>
            <span className="tx-detail-value">#{tx.id}</span>
          </div>
          <div className="tx-detail-row">
            <span className="tx-detail-label">Type</span>
            <span className="tx-detail-value">{tx.type}</span>
          </div>
          <div className="tx-detail-row">
            <span className="tx-detail-label">Amount</span>
            <span className="tx-detail-value">{displayTxAmount(tx)}</span>
          </div>
          <div className="tx-detail-row">
            <span className="tx-detail-label">Reference</span>
            <span className="tx-detail-value tx-detail-ref">{tx.reference || '—'}</span>
          </div>
          <div className="tx-detail-row">
            <span className="tx-detail-label">Status</span>
            <span className={`tx-detail-value wlt-tx-status wlt-tx-status--${tx.status}`}>{tx.status}</span>
          </div>
          {tx.otp_required ? (
            <div className="tx-detail-row">
              <span className="tx-detail-label">Authorization</span>
              <span className="tx-detail-value">OTP sent to the business phone</span>
            </div>
          ) : null}
          {tx.status === 'failed' && tx.failure_reason ? (
            <div className="tx-detail-row">
              <span className="tx-detail-label">Failure reason</span>
              <span className="tx-detail-value">{tx.failure_reason}</span>
            </div>
          ) : null}
          <div className="tx-detail-row">
            <span className="tx-detail-label">Date</span>
            <span className="tx-detail-value">{formatFullDate(tx.created_at)}</span>
          </div>
        </div>
        <div className="tx-detail-actions">
          <button className="tx-detail-action tx-detail-action--ok" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}

function WithdrawConfirmModal({ amount, accountName, accountNumber, selectedBank, onConfirm, onCancel, processing }) {
  const bankName = NIGERIAN_BANKS.find((b) => b.code === selectedBank)?.name || selectedBank
  const maskedAccount = accountNumber.replace(/\d(?=\d{4})/g, '*')

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !processing) onCancel()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onCancel, processing])

  return (
    <div className="modal-overlay" onClick={() => !processing && onCancel()}>
      <div
        className="confirm-modal wlt-withdraw-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="withdraw-confirm-title"
        aria-describedby="withdraw-confirm-description"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wlt-withdraw-modal-header">
          <div className="wlt-withdraw-modal-icon"><ArrowUpRight size={20} /></div>
          <div>
            <h3 id="withdraw-confirm-title" className="confirm-modal-title">Confirm Withdrawal</h3>
            <p id="withdraw-confirm-description" className="confirm-modal-text">Review the details below</p>
          </div>
        </div>
        <div className="wlt-withdraw-modal-amount">{displayBalance(amount)}</div>
        <dl className="wlt-withdraw-modal-details">
          <div className="wlt-withdraw-modal-detail">
            <dt>Account Name</dt>
            <dd>{accountName}</dd>
          </div>
          <div className="wlt-withdraw-modal-detail">
            <dt>Account Number</dt>
            <dd>{maskedAccount}</dd>
          </div>
          <div className="wlt-withdraw-modal-detail">
            <dt>Bank</dt>
            <dd>{bankName}</dd>
          </div>
        </dl>
        <div className="confirm-modal-actions">
          <button type="button" className="confirm-modal-btn confirm-modal-btn--cancel" onClick={onCancel} disabled={processing}>
            Cancel
          </button>
          <button type="button" className="confirm-modal-btn confirm-modal-btn--danger" onClick={onConfirm} disabled={processing}>
            {processing ? 'Processing…' : `Confirm ₦${amount}`}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── Simple mini chart (inline SVG, no deps) ── */
function MiniChart({ transactions, startingBalance }) {
  const pts = useMemo(() => {
    const sorted = [...transactions].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    if (!sorted.length) return []
    let running = Number.isFinite(startingBalance) ? startingBalance : 0
    return [
      { running },
      ...sorted.map((tx) => {
        running += signedAmount(tx)
        return { ...tx, running }
      }),
    ]
  }, [transactions, startingBalance])

  if (!pts.length) {
    return <div className="wlt-chart-empty" role="status">No wallet activity in this period</div>
  }

  const vals = pts.map(p => p.running)
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const range = max - min || 1
  const w = 400, h = 120
  const pad = 8
  const drawW = w - pad * 2
  const drawH = h - pad * 2

  const points = pts.map((p, i) => ({
    x: pad + (i / (pts.length - 1)) * drawW,
    y: pad + drawH - ((p.running - min) / range) * drawH,
  }))
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L${points[points.length - 1].x} ${h + 1} L${points[0].x} ${h + 1} Z`

  return (
    <svg className="wlt-chart-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Wallet balance trend">
      <defs>
        <linearGradient id="cht-grd" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.2" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((r) => (
        <line key={r} x1="0" y1={h * r} x2={w} y2={h * r} stroke="var(--gray-100)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      <path d={area} fill="url(#cht-grd)" />
      <path d={line} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="3.5" fill="var(--primary)" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function WalletPage() {
  const { refreshUser } = useApp()
  const nav = useNavigate()
  const [wallet, setWallet] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [fundOpen, setFundOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [selectedChip, setSelectedChip] = useState(null)
  const [customAmount, setCustomAmount] = useState('')
  const [funding, setFunding] = useState(false)
  const [fundError, setFundError] = useState(null)
  const [withdrawAmount, setWithdrawAmount] = useState('')
  const [accountName, setAccountName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [selectedBank, setSelectedBank] = useState('')
  const [withdrawing, setWithdrawing] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalTxCount, setTotalTxCount] = useState(0)
  const [totalTxPages, setTotalTxPages] = useState(0)
  const [chartTransactions, setChartTransactions] = useState([])
  const [overviewRange, setOverviewRange] = useState('1M')
  const [withdrawSuccess, setWithdrawSuccess] = useState(null)
  const [withdrawError, setWithdrawError] = useState(null)
  const [withdrawErrorDetail, setWithdrawErrorDetail] = useState(null)
  const [showWithdrawConfirm, setShowWithdrawConfirm] = useState(false)
  const [txDetail, setTxDetail] = useState(null)
  const handlingCallback = useRef(false)
  const withdrawRequestRef = useRef(null)

  /* ── Handle Paystack callback (deposit status or reference/trxref) ── */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const depositStatus = params.get('deposit')
    const amount = params.get('amount')
    const balance = params.get('balance')
    const reference = params.get('reference') || params.get('trxref')
    const storedRef = reference ? null : localStorage.getItem('pending_deposit_ref')
    const ref = reference || storedRef

    if (!depositStatus && !ref) return

    handlingCallback.current = true

    if (depositStatus === 'failed') {
      nav('/wallet/declined', {
        replace: true,
        state: {
          error: 'Payment could not be verified. Please try again or contact support.',
          reference: ref,
        },
      })
      return
    }

    const query = ref ? `?reference=${encodeURIComponent(ref)}` : ''
    nav(`/wallet/success${query}`, {
      replace: true,
      state: { amount, balance, reference: ref },
    })
  }, [nav])

  const fetchData = useCallback(async (page = 1) => {
    setLoading(true); setError(null)
    try {
      const [w, tx] = await Promise.all([
        walletService.getWallet(),
        walletService.transactions({ page, page_size: PAGE_SIZE }),
      ])
      setWallet(w)
      refreshUser()
      const items = Array.isArray(tx) ? tx : (tx.results ?? [])
      setTransactions(items)
      if (!Array.isArray(tx)) {
        setTotalTxCount(tx.count ?? items.length)
        setTotalTxPages(Math.ceil((tx.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalTxCount(items.length)
        setTotalTxPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      setWallet(null)
      setTransactions([])
      setTotalTxCount(0)
      setTotalTxPages(0)
      setError(err?.data?.detail || err?.message || 'Could not load your wallet. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [refreshUser])

  const fetchChartData = useCallback(async () => {
    try {
      const allItems = []
      let page = 1
      let hasMore = true

      while (hasMore) {
        const tx = await walletService.transactions({ page, page_size: 500 })
        if (Array.isArray(tx)) {
          allItems.push(...tx)
          break
        }

        const items = tx?.results ?? []
        allItems.push(...items)
        const count = Number(tx?.count)
        hasMore = items.length > 0 && (
          Boolean(tx?.next) || (Number.isFinite(count) && count > allItems.length)
        )
        page += 1
      }

      setChartTransactions(allItems)
    } catch {
      setChartTransactions([])
    }
  }, [])

  useEffect(() => {
    if (!handlingCallback.current) fetchData(currentPage)
  }, [currentPage, fetchData])

  useEffect(() => {
    if (!handlingCallback.current) fetchChartData()
  }, [fetchChartData])

  useEffect(() => {
    if (!transactions.some((tx) => tx.type === 'withdrawal' && tx.status === 'pending')) {
      return undefined
    }

    let active = true
    const refreshPendingWithdrawals = async () => {
      try {
        const [freshWallet, page] = await Promise.all([
          walletService.getWallet(),
          walletService.transactions({ page: currentPage, page_size: PAGE_SIZE }),
        ])
        if (!active) return
        setWallet(freshWallet)
        refreshUser()
        const items = Array.isArray(page) ? page : (page.results ?? [])
        setTransactions(items)
        if (!Array.isArray(page)) {
          setTotalTxCount(page.count ?? items.length)
          setTotalTxPages(Math.ceil((page.count ?? items.length) / PAGE_SIZE))
        }
      } catch (refreshError) {
        console.error('Failed to refresh pending withdrawal status:', refreshError)
      }
    }

    const timer = window.setInterval(refreshPendingWithdrawals, 10000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [currentPage, refreshUser, transactions])

  const balanceTx = useMemo(
    () => chartTransactions.filter(affectsWalletBalance),
    [chartTransactions],
  )

  const overviewTx = useMemo(() => {
    const range = OVERVIEW_RANGES.find((r) => r.key === overviewRange)
    if (!range?.days) return balanceTx
    const cutoff = Date.now() - range.days * 86400000
    return balanceTx.filter((tx) => new Date(tx.created_at).getTime() >= cutoff)
  }, [balanceTx, overviewRange])

  const overviewNet = useMemo(
    () => overviewTx.reduce((sum, tx) => sum + signedAmount(tx), 0),
    [overviewTx],
  )

  const overviewStartBalance = useMemo(() => {
    const current = Number.parseFloat(wallet?.balance ?? '0')
    return Number.isFinite(current) ? current - overviewNet : 0
  }, [overviewNet, wallet])

  const overviewChange = useMemo(() => {
    if (!overviewTx.length || overviewStartBalance <= 0) return null
    return (overviewNet / overviewStartBalance) * 100
  }, [overviewTx.length, overviewNet, overviewStartBalance])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const resetWithdrawForm = () => {
    setWithdrawOpen(false)
    setWithdrawAmount('')
    setAccountName('')
    setAccountNumber('')
    setSelectedBank('')
    setWithdrawSuccess(null)
    setWithdrawError(null)
    setWithdrawErrorDetail(null)
    setShowWithdrawConfirm(false)
  }

  const handleChipClick = (idx) => {
    setSelectedChip(idx)
    if (idx !== AMOUNT_CHIPS.length - 1) setCustomAmount('')
  }

  const getFundAmount = () => {
    if (selectedChip === null) return null
    if (selectedChip === AMOUNT_CHIPS.length - 1) {
      const value = customAmount.trim()
      if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null
      const num = Number(value)
      return Number.isFinite(num) && num >= 1 ? num.toFixed(2) : null
    }
    return AMOUNT_CHIPS[selectedChip].value
  }

  const handleFund = async () => {
    const amount = getFundAmount()
    if (funding) return
    if (!amount) {
      setFundError('Enter a valid deposit amount of at least ₦1.00.')
      return
    }
    setFunding(true)
    setFundError(null)
    try {
      const res = await walletService.initializeDeposit({ amount, frontend_url: window.location.origin })
      if (!res?.authorization_url || !res?.reference) {
        throw new Error('The payment provider did not return checkout details. Please try again.')
      }
      const checkoutUrl = new URL(res.authorization_url)
      if (checkoutUrl.protocol !== 'https:') {
        throw new Error('The payment provider returned an invalid checkout URL. Please try again.')
      }
      localStorage.setItem('pending_deposit_ref', res.reference)
      window.location.assign(checkoutUrl.href)
    } catch (e) {
      // Never fake a local balance: the server wallet is what escrow
      // funding checks, so a UI-only credit makes the next step fail.
      setFundError(e?.data?.detail ?? e?.message ?? 'Unable to start a deposit. Please try again.')
    } finally {
      setFunding(false)
    }
  }

  const handleWithdraw = async () => {
    if (withdrawing) return
    if (!withdrawAmountValid || withdrawAmountNum < 1) {
      setWithdrawError('Enter an amount of at least ₦1.00 using digits and up to two decimal places. Do not use commas or currency symbols.')
      return
    }
    if (withdrawAmountNum > balanceNum) {
      setWithdrawError('The withdrawal amount exceeds your available balance.')
      return
    }
    const amountNum = withdrawAmountNum
    const amount = amountNum.toFixed(2)
    if (!accountName.trim()) { setWithdrawError('Enter the account name.'); return }
    if (!accountNumber.trim() || accountNumber.length < 10) { setWithdrawError('Enter a valid 10-digit account number.'); return }
    if (!selectedBank) { setWithdrawError('Select a bank.'); return }
    const withdrawal = {
      amount,
      account_name: accountName.trim(),
      account_number: accountNumber.trim(),
      bank_code: selectedBank,
    }
    const fingerprint = JSON.stringify(withdrawal)
    let retryRequest = withdrawRequestRef.current
    if (!retryRequest || retryRequest.fingerprint !== fingerprint) {
      const randomId = globalThis.crypto?.randomUUID?.()
        ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
      retryRequest = { fingerprint, key: `wd_${randomId}` }
      withdrawRequestRef.current = retryRequest
    }
    setWithdrawing(true)
    setWithdrawError(null)
    setWithdrawSuccess(null)
    try {
      const res = await walletService.withdraw({
        ...withdrawal,
        idempotency_key: retryRequest.key,
      })
      const transactionStatus = res.transaction?.status
      if (['pending', 'completed', 'failed'].includes(transactionStatus)) {
        withdrawRequestRef.current = null
      }
      setWallet(res.wallet)
      const recipient = accountName.trim()
      setTxDetail(res.transaction)
      const txPage = ['pending', 'failed'].includes(transactionStatus) ? 1 : currentPage
      if (txPage !== currentPage) setCurrentPage(txPage)
      const tx = await walletService.transactions({ page: txPage, page_size: PAGE_SIZE }).catch((refreshError) => {
        console.error('Failed to refresh transactions:', refreshError)
        return null
      })
      if (tx) {
        const items = Array.isArray(tx) ? tx : (tx.results ?? [])
        setTransactions(items)
        if (!Array.isArray(tx)) {
          setTotalTxCount(tx.count ?? items.length)
          setTotalTxPages(Math.ceil((tx.count ?? items.length) / PAGE_SIZE))
        } else {
          setTotalTxCount(items.length)
          setTotalTxPages(Math.ceil(items.length / PAGE_SIZE))
        }
      }
      // resetWithdrawForm() clears the result messages, so set them afterwards;
      // the page-level banner (not the closed sheet) is what the user sees.
      resetWithdrawForm()
      if (transactionStatus === 'failed') {
        setWithdrawError(
          `${res.transaction?.failure_reason || 'Paystack could not complete this withdrawal.'} The reserved funds have been returned to your wallet.`
        )
        setWithdrawErrorDetail(null)
      } else if (transactionStatus === 'pending') {
        setWithdrawSuccess(
          res.transaction?.otp_required
            ? `₦${amount} is awaiting authorization. An OTP has been sent to the business phone to complete the transaction.`
            : `₦${amount} is being processed for ${recipient}. Your balance is reserved, and this status will refresh automatically.`
        )
      } else if (transactionStatus === 'completed') {
        setWithdrawSuccess(`₦${amount} sent to ${recipient} successfully!`)
      } else {
        setWithdrawError(
          'The withdrawal status could not be confirmed. Check your transaction history before trying again.'
        )
        setWithdrawErrorDetail(null)
      }
    } catch (e) {
      console.error('Withdraw failed:', e)
      setWithdrawError(e?.data?.transfer?.[0] || e?.data?.idempotency_key?.[0] || e?.data?.detail || e?.message || 'Withdrawal failed.')
      setWithdrawErrorDetail(JSON.stringify(e?.data || e, null, 2))
    } finally {
      setWithdrawing(false)
    }
  }

  if (loading) {
    return (
      <div className="br-loading" style={{ flex: 1 }}><div className="br-spinner" /><span>Loading wallet…</span></div>
    )
  }

  if (error) {
    return (
        <div className="br-error" style={{ flex: 1 }}>
          <p>{error}</p>
          <button className="br-retry-btn" onClick={() => { fetchData(currentPage); fetchChartData() }}><RefreshCw size={14} /> Retry</button>
        </div>
    )
  }

  const fundAmount = getFundAmount()
  const balanceNum = parseFloat(wallet?.balance || '0')
  const withdrawAmountValid = /^\d+(?:\.\d{1,2})?$/.test(withdrawAmount)
    && Number.isFinite(Number(withdrawAmount))
  const withdrawAmountNum = withdrawAmountValid ? Number(withdrawAmount) : Number.NaN

  return (
    <div className="wlt-page">
      {/* ── Transaction detail modal ── */}
      <TxDetailModal tx={txDetail} onClose={() => setTxDetail(null)} />

      {/* ── Deposit result modals ── */}
      {/* ── Withdraw confirmation modal ── */}
      {showWithdrawConfirm && (
        <WithdrawConfirmModal
          amount={withdrawAmountNum.toFixed(2)}
          accountName={accountName.trim()}
          accountNumber={accountNumber.trim()}
          selectedBank={selectedBank}
          onCancel={() => setShowWithdrawConfirm(false)}
          onConfirm={() => { setShowWithdrawConfirm(false); handleWithdraw() }}
          processing={withdrawing}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════
         DASHBOARD LAYOUT
         ══════════════════════════════════════════════════════════════ */}
      <div className="wlt-dashboard">

        {/* ──────────── LEFT COLUMN ──────────── */}
        <div className="wlt-main">

          {withdrawSuccess && !withdrawOpen && (
            <div className="wlt-af-success" style={{ marginBottom: 12 }} role="status" aria-live="polite">
              <CheckCircle size={16} />
              <span>{withdrawSuccess}</span>
              <button
                type="button"
                onClick={() => setWithdrawSuccess(null)}
                aria-label="Dismiss"
                style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          )}

          {withdrawError && !withdrawOpen && (
            <div className="wlt-af-error" style={{ marginBottom: 12 }} role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <X size={16} />
                <span>{withdrawError}</span>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawError(null)}
                aria-label="Dismiss withdrawal error"
                style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          )}

          {/* ── Section 1: Wallet Overview ── */}
          <div className="wlt-card wlt-overview-card">
            <div className="wlt-overview-top">
              <h2 className="wlt-overview-title">Wallet Overview</h2>
              <div className="wlt-overview-chips" role="group" aria-label="Overview period">
                {OVERVIEW_RANGES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className={`wlt-ov-chip${overviewRange === r.key ? ' wlt-ov-chip--active' : ''}`}
                    aria-pressed={overviewRange === r.key}
                    onClick={() => setOverviewRange(r.key)}
                  >
                    {r.key}
                  </button>
                ))}
              </div>
            </div>

            <div className="wlt-overview-balance">
              <span className="wlt-ov-label">Total Balance</span>
              <div className="wlt-ov-row">
                <span className="wlt-ov-amount">{displayBalance(wallet?.balance)}</span>
                {overviewChange === null ? (
                  <span
                    className="wlt-ov-change"
                    title={!overviewTx.length
                      ? 'No wallet activity in this period'
                      : 'Percentage change is unavailable when the opening balance is zero'}
                  >
                    —
                  </span>
                ) : (
                  <span className={`wlt-ov-change ${overviewChange >= 0 ? 'wlt-ov-change--up' : 'wlt-ov-change--down'}`}>
                    {overviewChange >= 0 ? '+' : ''}{overviewChange.toFixed(1)}%
                  </span>
                )}
              </div>
            </div>

            <div className="wlt-chart-wrap">
              <MiniChart transactions={overviewTx} startingBalance={overviewStartBalance} />
            </div>
          </div>

          {/* ── Section 2: Transaction History ── */}
          <div className="wlt-card wlt-tx-card">
            <div className="wlt-tx-card-header">
              <h3 className="wlt-tx-card-title">Transaction History</h3>
              {!loading && transactions.length > 0 && (
                <span className="wlt-tx-count">{totalTxCount} total</span>
              )}
            </div>

            {transactions.length === 0 ? (
              <div className="wlt-empty-tx">
                <Wallet size={32} strokeWidth={1.2} />
                <h3>No transactions yet</h3>
                <p>Your deposits and payments will appear here.</p>
              </div>
            ) : (
              <>
                <div className="wlt-tx-table">
                  {transactions.map((tx) => {
                  const Icon = TX_ICONS[tx.type]
                  const iconStyle = TX_ICON_COLORS[tx.type] ?? { bg: 'var(--gray-100)', color: 'var(--gray-600)' }
                  const isNegative = isOutflow(tx.type)
                  return (
                    <div key={tx.id} className="wlt-tx-row" onClick={() => setTxDetail(tx)}>
                      <div className="wlt-tx-left">
                        <div className="wlt-tx-icon" style={{ background: iconStyle.bg, color: iconStyle.color }}>
                          {Icon && <Icon size={14} strokeWidth={2} />}
                        </div>
                        <div className="wlt-tx-info">
                          <div className="wlt-tx-desc">{tx.description || tx.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</div>
                          <div className="wlt-tx-date">
                            {formatDate(tx.created_at)}
                            {tx.reference && <span className="wlt-tx-ref"> · Ref: {tx.reference}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="wlt-tx-right">
                        <span className={`wlt-tx-amount ${isNegative ? 'wlt-tx-amount--negative' : 'wlt-tx-amount--positive'}`}>
                          {displayTxAmount(tx)}
                        </span>
                        <span className={`wlt-tx-status wlt-tx-status--${tx.status}`}>{tx.status}</span>
                      </div>
                    </div>
                  )
                })}
                </div>
                <Pagination
                  currentPage={currentPage}
                  totalPages={totalTxPages}
                  totalCount={totalTxCount}
                  pageSize={PAGE_SIZE}
                  loading={loading}
                  onPageChange={handlePageChange}
                />
              </>
            )}
          </div>
        </div>

        {/* ──────────── RIGHT SIDEBAR ──────────── */}
        <aside className="wlt-sidebar">

          {/* ── Card 1: Promo ── */}
          <div className="wlt-card wlt-promo-card">
            <div className="wlt-promo-bg" />
            <div className="wlt-promo-content">
              <div className="wlt-promo-icon">
                <Lock size={18} strokeWidth={2.5} />
              </div>
              <h3 className="wlt-promo-title">Escrow Protected</h3>
              <p className="wlt-promo-desc">Your funds are held securely until both parties are satisfied with the transaction.</p>
            </div>
          </div>

          {/* ── Card 2: Quick Actions ── */}
          <div className="wlt-card wlt-actions-card">
            <div className="wlt-actions-tabs">
              <button
                className={`wlt-actions-tab${fundOpen ? ' wlt-actions-tab--active' : ''}`}
                onClick={() => { setFundOpen(true); setWithdrawOpen(false) }}
              >
                <Plus size={14} strokeWidth={2.5} /> Fund
              </button>
              <button
                className={`wlt-actions-tab${withdrawOpen ? ' wlt-actions-tab--active' : ''}`}
                onClick={() => { setWithdrawOpen(true); setFundOpen(false) }}
                disabled={balanceNum < 1}
                title={balanceNum < 1 ? 'Insufficient balance' : ''}
              >
                <ArrowUpRight size={14} strokeWidth={2.5} /> Withdraw
              </button>
            </div>

            <div className="wlt-actions-body">
              {fundOpen && (
                <div className="wlt-actions-form">
                  <div className="wlt-af-label">Select amount</div>
                  <div className="wlt-chips">
                    {AMOUNT_CHIPS.map((chip, idx) => (
                      <button
                        key={chip.label}
                        className={`wlt-chip${selectedChip === idx ? ' wlt-chip--active' : ''}`}
                        onClick={() => handleChipClick(idx)}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                  {selectedChip === AMOUNT_CHIPS.length - 1 && (
                    <input
                      className="wlt-fund-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="Enter amount (e.g. 75.00)"
                      value={customAmount}
                      onChange={(e) => {
                        setCustomAmount(e.target.value)
                        setFundError(null)
                      }}
                      autoFocus
                    />
                  )}
                  {selectedChip === AMOUNT_CHIPS.length - 1 && customAmount && !fundAmount && (
                    <div className="wlt-af-hint" role="alert">
                      Enter at least ₦1.00 with no more than two decimal places.
                    </div>
                  )}
                  {fundError && (
                    <div className="wlt-af-error">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <X size={16} /> {fundError}
                      </div>
                    </div>
                  )}
                  <button className="wlt-af-btn" disabled={!fundAmount || funding} onClick={handleFund}>
                    {funding ? 'Redirecting…' : `Deposit ${fundAmount ? `₦${fundAmount}` : ''}`}
                  </button>
                  <div className="wlt-paystack-badge">
                    <img src="https://paystack.com/brand-assets/Paystack_Logo.png" alt="Paystack" style={{ height: 16 }} />
                    <span>Secured by Paystack</span>
                  </div>
                </div>
              )}

              {withdrawOpen && (
                <div className="wlt-actions-form">
                  {withdrawSuccess && (
                    <div className="wlt-af-success"><CheckCircle size={16} /> {withdrawSuccess}</div>
                  )}
                  {withdrawError && (
                    <div className="wlt-af-error">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <X size={16} /> {withdrawError}
                      </div>
                      {withdrawErrorDetail && (
                        <details style={{ fontSize: 11, marginTop: 4 }}>
                          <summary style={{ cursor: 'pointer', color: 'var(--gray-500)' }}>Error details</summary>
                          <pre style={{ marginTop: 4, padding: 8, background: '#FEF2F2', borderRadius: 4, overflowX: 'auto', whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: 11 }}>{withdrawErrorDetail}</pre>
                        </details>
                      )}
                    </div>
                  )}

                  <div className="wlt-af-field">
                    <label className="wlt-af-field-label">Amount</label>
                    <input
                      className="wlt-af-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="Enter amount"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                    />
                    {withdrawAmount && !withdrawAmountValid && (
                      <span className="wlt-af-hint" role="alert">
                        Use digits and up to two decimal places only. Do not use commas or currency symbols.
                      </span>
                    )}
                    {withdrawAmountValid && withdrawAmountNum > balanceNum && (
                      <span className="wlt-af-hint">Exceeds balance ({displayBalance(wallet?.balance)})</span>
                    )}
                  </div>

                  <div className="wlt-af-field">
                    <label className="wlt-af-field-label">Account Name</label>
                    <input className="wlt-af-input" type="text" placeholder="e.g. John Doe" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
                  </div>

                  <div className="wlt-af-field">
                    <label className="wlt-af-field-label">Account Number</label>
                    <input className="wlt-af-input" type="text" inputMode="numeric" placeholder="10-digit account number" maxLength={10} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))} />
                  </div>

                  <div className="wlt-af-field">
                    <label className="wlt-af-field-label">Bank</label>
                    <select className="wlt-af-input wlt-af-select" value={selectedBank} onChange={(e) => setSelectedBank(e.target.value)}>
                      <option value="">Select a bank</option>
                      {NIGERIAN_BANKS.map((bank) => (
                        <option key={bank.code} value={bank.code}>{bank.name}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    className="wlt-af-btn wlt-af-btn--danger"
                    disabled={
                      !withdrawAmountValid || withdrawAmountNum < 1 ||
                      withdrawAmountNum > balanceNum ||
                      !accountName.trim() || accountNumber.length < 10 || !selectedBank || withdrawing
                    }
                    onClick={() => setShowWithdrawConfirm(true)}
                  >
                    {withdrawing ? 'Processing…' : `Withdraw ₦${withdrawAmount || '0'}`}
                  </button>
                </div>
              )}

              {!fundOpen && !withdrawOpen && (
                <div className="wlt-actions-idle">
                  <Wallet size={28} strokeWidth={1.2} />
                  <p>Choose an action above to deposit or withdraw funds.</p>
                </div>
              )}
            </div>
          </div>

        </aside>
      </div>
    </div>
  )
}
