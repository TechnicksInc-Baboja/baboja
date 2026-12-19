import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { AlertTriangle, CheckCircle, RefreshCw, Wallet } from 'lucide-react'
import { walletService } from '../../services'

/* Accepts DRF decimal strings or plain numbers. */
function moneyParts(value) {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  if (!Number.isFinite(n)) return null
  const negative = n < 0
  const [int, dec = '00'] = Math.abs(n).toFixed(2).split('.')
  return { negative, int: int.replace(/\B(?=(\d{3})+(?!\d))/g, ','), dec }
}

function displayAmount(value) {
  const parts = moneyParts(value)
  if (!parts) return '₦0.00'
  return `${parts.negative ? '-₦' : '+₦'}${parts.int}.${parts.dec}`
}

function displayBalance(value) {
  const parts = moneyParts(value)
  if (!parts) return '₦0.00'
  return `₦${parts.int}.${parts.dec}`
}

export default function PaymentSuccessPage() {
  const nav = useNavigate()
  const { state } = useLocation()
  const params = new URLSearchParams(window.location.search)
  const reference = state?.reference || params.get('reference') || params.get('trxref')

  const [status, setStatus] = useState(reference ? 'verifying' : 'error')
  const [verification, setVerification] = useState(null)
  const [error, setError] = useState(
    reference ? '' : 'We could not find a payment reference, so this payment is not confirmed.'
  )

  const verify = async () => {
    if (!reference) return
    setStatus('verifying')
    setError('')
    try {
      const res = await walletService.verifyDeposit({ reference })
      setVerification(res)
      if (localStorage.getItem('pending_deposit_ref') === reference) {
        localStorage.removeItem('pending_deposit_ref')
      }
      setStatus('success')
    } catch (err) {
      setError(
        err?.data?.reference?.[0] || err?.data?.detail || err?.message
          || 'This payment could not be verified. If you were debited, contact support with your reference.'
      )
      setStatus('error')
    }
  }

  useEffect(() => {
    verify()
    // Only re-run when the reference changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference])

  if (status === 'verifying') {
    return (
      <div className="ps-page">
        <div className="ps-card">
          <div className="br-loading" style={{ padding: '24px 0' }}>
            <div className="br-spinner" />
            <span>Confirming your payment with Paystack…</span>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="ps-page">
        <div className="ps-card">
          <div className="ps-icon" style={{ color: '#dc2626' }}>
            <AlertTriangle size={48} strokeWidth={1.5} />
          </div>
          <h1 className="ps-title">Payment not confirmed</h1>
          <p className="ps-subtitle">{error}</p>

          <div className="ps-details">
            <div className="ps-row">
              <span className="ps-label">Reference</span>
              <span className="ps-value">{reference || '—'}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {reference && (
              <button className="ps-back-btn" onClick={verify}>
                <RefreshCw size={16} strokeWidth={2} /> Try again
              </button>
            )}
            <button className="ps-back-btn" onClick={() => nav('/wallet', { replace: true })}>
              <Wallet size={16} strokeWidth={2} /> Back to Wallet
            </button>
          </div>
        </div>
      </div>
    )
  }

  const amount = verification?.transaction?.amount || state?.amount
  const balance = verification?.wallet?.balance || state?.balance
  const confirmedReference = verification?.transaction?.reference || reference

  return (
    <div className="ps-page">
      <div className="ps-card">
        <div className="ps-icon">
          <CheckCircle size={48} strokeWidth={1.5} />
        </div>
        <h1 className="ps-title">Payment Successful</h1>
        <p className="ps-subtitle">Your wallet has been credited</p>

        <div className="ps-amount">{displayAmount(amount)}</div>

        <div className="ps-details">
          <div className="ps-row">
            <span className="ps-label">Reference</span>
            <span className="ps-value">{confirmedReference || '—'}</span>
          </div>
          <div className="ps-row">
            <span className="ps-label">Payment Method</span>
            <span className="ps-value">Paystack</span>
          </div>
          <div className="ps-row">
            <span className="ps-label">Status</span>
            <span className="ps-value ps-value--success">Completed</span>
          </div>
          <div className="ps-divider" />
          <div className="ps-row">
            <span className="ps-label">New Balance</span>
            <span className="ps-value ps-value--balance">{displayBalance(balance)}</span>
          </div>
        </div>

        <button className="ps-back-btn" onClick={() => nav('/wallet', { replace: true })}>
          <Wallet size={16} strokeWidth={2} /> Back to Wallet
        </button>
      </div>
    </div>
  )
}
