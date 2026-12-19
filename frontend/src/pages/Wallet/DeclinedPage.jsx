import { useNavigate, useLocation } from 'react-router-dom'
import { X, Wallet } from 'lucide-react'

export default function DeclinedPage() {
  const nav = useNavigate()
  const { state } = useLocation()
  const error = state?.error || 'Your transaction could not be completed.'

  return (
    <div className="ps-page">
      <div className="ps-card">
        <div className="ps-icon" style={{ background: '#FEF2F2', color: '#DC2626' }}>
          <X size={48} strokeWidth={1.5} />
        </div>
        <h1 className="ps-title">Payment not confirmed</h1>
        <p className="ps-subtitle">{error}</p>
        <div className="ps-details">
          <p style={{ textAlign: 'center', color: 'var(--gray-500)', fontSize: 14, lineHeight: 1.5 }}>
            Check your wallet before trying the payment again. If you were charged and the funds
            do not appear, contact support with your payment reference.
          </p>
        </div>
        <div style={{ marginTop: 24, display: 'flex', gap: 12, justifyContent: 'center' }}>
          <button className="ps-back-btn" onClick={() => nav('/wallet', { replace: true })}>
            Check Wallet
          </button>
          <button className="ps-back-btn" onClick={() => nav('/wallet')}>
            <Wallet size={16} strokeWidth={2} /> Back to Wallet
          </button>
        </div>
      </div>
    </div>
  )
}
