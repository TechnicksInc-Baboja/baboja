import { useState } from 'react'
import { CheckCircle, ArrowLeftCircle, Scale, ArrowUpCircle } from 'lucide-react'

interface DisputeActionModalProps {
  action: string
  label: string
  isDanger?: boolean
  isSecondary?: boolean
  isWarning?: boolean
  escrowAmount?: string | null
  onSubmit: (note: string, extra?: Record<string, any>) => Promise<void>
  onClose: () => void
}

const ACTION_ICONS: Record<string, any> = {
  release: CheckCircle, refund: ArrowLeftCircle,
  partial_refund: Scale, escalate: ArrowUpCircle,
}

const ACTION_EXPLANATIONS: Record<string, string> = {
  release: 'Release the full escrow amount to the seller.',
  refund: 'Refund the full escrow amount to the buyer.',
  partial_refund: 'Split the escrow amount between buyer and seller.',
  escalate: 'Escalate this dispute to senior review.',
}

// The backend parses these as Decimal(2dp) and requires an exact match with
// the escrow, so the browser must do the same: work in minor units (kobo)
// instead of floats, and reject more than two decimal places up front.
function amountToMinor(value: string): number | null {
  if (!/^\d*\.?\d{0,2}$/.test(value)) return null
  const [whole = '', frac = ''] = value.split('.')
  return Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2))
}

const STATUS_PREVIEW: Record<string, string> = {
  release: 'Resolved — Funds released to seller',
  refund: 'Resolved — Funds refunded to buyer',
  partial_refund: 'Resolved — Funds split',
  escalate: 'Reviewing — Escalated to senior review',
}

export default function DisputeActionModal({ action, label, isDanger, isSecondary, isWarning, escrowAmount, onSubmit, onClose }: DisputeActionModalProps) {
  const [note, setNote] = useState('')
  const [buyerAmount, setBuyerAmount] = useState('')
  const [sellerAmount, setSellerAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const Icon = ACTION_ICONS[action]

  const getBtnClass = () => {
    if (isDanger) return 'ad-rd-modal-btn ad-rd-modal-btn-confirm'
    if (isSecondary) return 'ad-rd-modal-btn ad-rd-modal-btn-secondary'
    if (isWarning) return 'ad-rd-modal-btn ad-rd-modal-btn-warning'
    return 'ad-rd-modal-btn ad-rd-modal-btn-confirm'
  }

  const handleSubmit = async () => {
    if (!note || note.length < 10) { setError('Note must be at least 10 characters.'); return }
    if (action === 'partial_refund') {
      if (!buyerAmount || !sellerAmount) { setError('Both buyer and seller amounts are required.'); return }
      const buyerMinor = amountToMinor(buyerAmount)
      const sellerMinor = amountToMinor(sellerAmount)
      if (buyerMinor === null || sellerMinor === null) {
        setError('Enter each amount as a number with at most 2 decimal places.')
        return
      }
      if (buyerMinor <= 0 || sellerMinor <= 0) { setError('Amounts must be positive.'); return }
      const escrowMinor = escrowAmount ? amountToMinor(escrowAmount) : null
      if (escrowMinor !== null && buyerMinor + sellerMinor !== escrowMinor) {
        setError(`Buyer + seller amounts must equal the escrow amount (₦${(escrowMinor / 100).toFixed(2)}).`)
        return
      }
    }
    setSubmitting(true); setError('')
    try {
      const extra = action === 'partial_refund' ? { partial_refund_buyer: buyerAmount, partial_refund_seller: sellerAmount } : undefined
      await onSubmit(note, extra)
    } catch (e: any) {
      setError(e.message || 'Action failed.'); setSubmitting(false)
    }
  }

  return (
    <div className="ad-rd-modal-overlay" onClick={onClose}>
      <div className="ad-rd-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} color={isDanger ? '#ef4444' : isWarning ? '#f97316' : isSecondary ? '#3b82f6' : '#ef4444'} />}
          <h2>{label}</h2>
        </div>
        <p>{ACTION_EXPLANATIONS[action] || 'Confirm this action.'}</p>

        {error && <div className="ad-rd-modal-error">{error}</div>}

        <div className="ad-rd-modal-preview">
          Status will change to: <strong>{STATUS_PREVIEW[action] || 'Updated'}</strong>
        </div>

        {action === 'partial_refund' && (
          <div className="ad-rd-modal-amounts">
            <div className="ad-rd-modal-amount-field">
              <label className="ad-rd-modal-label">Buyer Refund (₦)</label>
              <input className="ad-rd-modal-input" type="number" step="0.01" min="0" placeholder="0.00"
                value={buyerAmount} onChange={(e) => setBuyerAmount(e.target.value)} disabled={submitting} />
            </div>
            <div className="ad-rd-modal-amount-field">
              <label className="ad-rd-modal-label">Seller Release (₦)</label>
              <input className="ad-rd-modal-input" type="number" step="0.01" min="0" placeholder="0.00"
                value={sellerAmount} onChange={(e) => setSellerAmount(e.target.value)} disabled={submitting} />
            </div>
            <div className="ad-rd-modal-amount-hint">
              The seller receives this amount minus the platform commission.
            </div>
            {escrowAmount && (
              <div className="ad-rd-modal-amount-hint">
                Escrow amount: <strong>₦{parseFloat(escrowAmount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                {' '}— the two amounts must add up to this.
              </div>
            )}
          </div>
        )}

        <label className="ad-rd-modal-label">Resolution Note</label>
        <textarea
          className="ad-rd-modal-textarea"
          placeholder="Explain the reasoning for this resolution..."
          value={note} onChange={(e) => setNote(e.target.value)}
          disabled={submitting}
        />

        <div className="ad-rd-modal-actions">
          <button className="ad-rd-modal-btn ad-rd-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button className={getBtnClass()} onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Processing...' : `Confirm ${label}`}
          </button>
        </div>
      </div>
    </div>
  )
}
