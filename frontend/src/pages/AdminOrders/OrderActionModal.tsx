import { useState } from 'react'

interface OrderActionModalProps {
  title: string
  description: string
  actionColor: string
  confirmLabel: string
  onConfirm: (reason: string) => Promise<void> | void
  onClose: () => void
}

export default function OrderActionModal({
  title, description, actionColor, confirmLabel,
  onConfirm, onClose,
}: OrderActionModalProps) {
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleConfirm = async () => {
    setSubmitting(true)
    setError('')
    try {
      await onConfirm(reason)
    } catch (e: any) {
      setError(e?.message || 'Action failed.')
    } finally {
      // A handler that throws (or resolves without closing the modal via an
      // error path) must not leave the button stuck on "Processing…".
      setSubmitting(false)
    }
  }

  return (
    <div className="ao-modal-overlay" onClick={onClose}>
      <div className="ao-modal" onClick={e => e.stopPropagation()}>
        <h2>{title}</h2>
        <p>{description}</p>
        <textarea
          placeholder="Enter reason for this action (min 10 characters)…"
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
        {error && <p className="ao-modal-error">{error}</p>}
        <div className="ao-modal-actions">
          <button className="ao-modal-cancel" onClick={onClose}>Cancel</button>
          <button
            className="ao-modal-confirm"
            style={{ background: actionColor }}
            disabled={reason.trim().length < 10 || submitting}
            onClick={handleConfirm}
          >
            {submitting ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
