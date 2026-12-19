import { useState } from 'react'
import { Shield, RotateCcw, Banknote, XCircle, AlertTriangle } from 'lucide-react'

interface EscrowActionModalProps {
  action: string
  label: string
  isDanger?: boolean
  isWarning?: boolean
  onSubmit: (reason: string) => Promise<void>
  onClose: () => void
}

const ACTION_ICONS: Record<string, any> = {
  release: Banknote, refund: RotateCcw, freeze: Shield, cancel: XCircle, escalate: AlertTriangle,
}

const ACTION_EXPLANATIONS: Record<string, string> = {
  release: 'This will release escrow funds to the seller. The order completes when the seller confirms receipt.',
  refund: 'This will refund the full escrow amount to the buyer and cancel the order.',
  freeze: 'This will place the escrow under review and prevent further actions.',
  cancel: 'This will cancel the escrow and order. Only available before funding.',
  escalate: 'This will escalate the dispute for admin review.',
}

const STATUS_PREVIEW: Record<string, string> = {
  release: 'Released', refund: 'Refunded', freeze: 'Under Review', cancel: 'Cancelled', escalate: 'Under Review',
}

export default function EscrowActionModal({ action, label, isDanger, isWarning, onSubmit, onClose }: EscrowActionModalProps) {
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const Icon = ACTION_ICONS[action]

  const handleSubmit = async () => {
    if (!reason || reason.length < 10) { setError('Reason must be at least 10 characters.'); return }
    setSubmitting(true); setError('')
    try { await onSubmit(reason) }
    catch (e: any) { setError(e.message || 'Action failed.') }
    finally { setSubmitting(false) }
  }

  return (
    <div className="ad-es-modal-overlay" onClick={onClose}>
      <div className="ad-es-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} color={isDanger ? '#ef4444' : isWarning ? '#f97316' : '#6366f1'} />}
          <h2>{label}</h2>
        </div>
        <p>{ACTION_EXPLANATIONS[action] || 'Confirm this action.'}</p>

        {error && <div className="ad-es-modal-error">{error}</div>}

        <div className="ad-es-modal-preview">
          Status will change to: <strong>{STATUS_PREVIEW[action] || 'Updated'}</strong>
        </div>

        <label className="ad-es-modal-label">Reason</label>
        <textarea
          className="ad-es-modal-textarea"
          placeholder="Explain why this action is being taken..."
          value={reason} onChange={(e) => setReason(e.target.value)}
          disabled={submitting}
        />

        <div className="ad-es-modal-actions">
          <button className="ad-es-modal-btn ad-es-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button
            className={`ad-es-modal-btn ${isDanger ? 'ad-es-modal-btn-danger' : isWarning ? 'ad-es-modal-btn-warning' : 'ad-es-modal-btn-confirm'}`}
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? 'Processing...' : `Confirm ${label}`}
          </button>
        </div>
      </div>
    </div>
  )
}
