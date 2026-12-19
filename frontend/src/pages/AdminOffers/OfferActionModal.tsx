import { useState } from 'react'
import { CheckCircle, XCircle, Flag, ArrowUpCircle } from 'lucide-react'

interface OfferActionModalProps {
  action: string
  label: string
  isDanger?: boolean
  isWarning?: boolean
  onSubmit: (note: string) => Promise<void>
  onClose: () => void
}

const ACTION_ICONS: Record<string, any> = {
  approve: CheckCircle, reject: XCircle, flag: Flag, escalate: ArrowUpCircle,
}

const ACTION_EXPLANATIONS: Record<string, string> = {
  approve: 'This will mark the offer as approved.',
  reject: 'This will reject the offer.',
  flag: 'This will flag the offer for further review.',
  escalate: 'This will escalate the offer to senior moderation.',
}

const STATUS_PREVIEW: Record<string, string> = {
  approve: 'Approved', reject: 'Rejected', flag: 'Flagged', escalate: 'Escalated',
}

export default function OfferActionModal({ action, label, isDanger, isWarning, onSubmit, onClose }: OfferActionModalProps) {
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const Icon = ACTION_ICONS[action]

  const handleSubmit = async () => {
    if (!note || note.length < 10) { setError('Note must be at least 10 characters.'); return }
    setSubmitting(true); setError('')
    try { await onSubmit(note) }
    catch (e: any) { setError(e.message || 'Action failed.') }
    finally { setSubmitting(false) }
  }

  return (
    <div className="ad-of-modal-overlay" onClick={onClose}>
      <div className="ad-of-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} color={isDanger ? '#ef4444' : isWarning ? '#f97316' : '#8b5cf6'} />}
          <h2>{label}</h2>
        </div>
        <p>{ACTION_EXPLANATIONS[action] || 'Confirm this action.'}</p>

        {error && <div className="ad-of-modal-error">{error}</div>}

        <div className="ad-of-modal-preview">
          Moderation status will change to: <strong>{STATUS_PREVIEW[action] || 'Updated'}</strong>
          {action === 'reject' && (
            <div style={{ marginTop: 4, color: '#f97316' }}>This will remove the offer from the marketplace.</div>
          )}
        </div>

        <label className="ad-of-modal-label">Reviewer Note</label>
        <textarea
          className="ad-of-modal-textarea"
          placeholder="Explain why this action is being taken..."
          value={note} onChange={(e) => setNote(e.target.value)}
          disabled={submitting}
        />

        <div className="ad-of-modal-actions">
          <button className="ad-of-modal-btn ad-of-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button
            className={`ad-of-modal-btn ${isDanger ? 'ad-of-modal-btn-danger' : isWarning ? 'ad-of-modal-btn-warning' : 'ad-of-modal-btn-confirm'}`}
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
