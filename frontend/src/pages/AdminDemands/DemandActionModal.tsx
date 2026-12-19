import { useState } from 'react'
import { CheckCircle, XCircle, RefreshCw, Flag, EyeOff } from 'lucide-react'

interface DemandActionModalProps {
  action: string
  label: string
  isDanger?: boolean
  isWarning?: boolean
  onSubmit: (note: string) => Promise<void>
  onClose: () => void
}

const ACTION_ICONS: Record<string, any> = {
  approve: CheckCircle, reject: XCircle, request_revision: RefreshCw, flag: Flag, hide: EyeOff,
}

const ACTION_EXPLANATIONS: Record<string, string> = {
  approve: 'This will mark the demand as approved.',
  reject: 'This will reject the demand and hide it from the marketplace.',
  request_revision: 'This will request the buyer to make changes to the demand.',
  flag: 'This will flag the demand for further review.',
  hide: 'This will hide the demand from the marketplace.',
}

const STATUS_PREVIEW: Record<string, string> = {
  approve: 'Approved', reject: 'Rejected', request_revision: 'Revision Requested', flag: 'Flagged', hide: 'Hidden',
}

export default function DemandActionModal({ action, label, isDanger, isWarning, onSubmit, onClose }: DemandActionModalProps) {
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
    <div className="ad-dm-modal-overlay" onClick={onClose}>
      <div className="ad-dm-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} color={isDanger ? '#ef4444' : isWarning ? '#f97316' : '#fbbf24'} />}
          <h2>{label}</h2>
        </div>
        <p>{ACTION_EXPLANATIONS[action] || 'Confirm this action.'}</p>

        {error && <div className="ad-dm-modal-error">{error}</div>}

        <div className="ad-dm-modal-preview">
          Moderation status will change to: <strong>{STATUS_PREVIEW[action] || 'Updated'}</strong>
          {['reject', 'hide'].includes(action) && (
            <div style={{ marginTop: 4, color: '#f97316' }}>This will hide the demand from the marketplace.</div>
          )}
        </div>

        <label className="ad-dm-modal-label">Reviewer Note</label>
        <textarea
          className="ad-dm-modal-textarea"
          placeholder="Explain why this action is being taken..."
          value={note} onChange={(e) => setNote(e.target.value)}
          disabled={submitting}
        />

        <div className="ad-dm-modal-actions">
          <button className="ad-dm-modal-btn ad-dm-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button
            className={`ad-dm-modal-btn ${isDanger ? 'ad-dm-modal-btn-danger' : isWarning ? 'ad-dm-modal-btn-warning' : 'ad-dm-modal-btn-confirm'}`}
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
