// ReasonModal — shared prompt that collects the required audit reason
// for administrative matching actions. Every write action in the
// matching control centre goes through this so the backend AdminActionLog
// always records administrator identity + timestamp + reason.
import { useState, useEffect, useRef } from 'react'

export default function ReasonModal({
  request,
  onClose,
  onSubmit,
}: {
  request: {
    title: string
    description?: string
    requireReason?: boolean
    confirmLabel?: string
    danger?: boolean
  }
  onClose: () => void
  onSubmit: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = () => {
    const value = reason.trim()
    if (request.requireReason && !value) {
      setError('A reason is required — it is recorded in the audit log.')
      return
    }
    onSubmit(value)
  }

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit()
  }

  return (
    <div
      className="ame-modal-overlay"
      onKeyDown={handleKey}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="ame-modal" role="dialog" aria-modal="true" aria-label={request.title}>
        <h4>{request.title}</h4>
        {request.description && <p className="ame-modal-description">{request.description}</p>}
        <textarea
          ref={inputRef}
          className="ame-input"
          rows={3}
          placeholder="Reason (recorded in the admin audit log)…"
          value={reason}
          onChange={e => { setReason(e.target.value); setError('') }}
        />
        {error && <div className="ame-modal-error">{error}</div>}
        <div className="ame-modal-actions">
          <button className="ame-btn ame-btn-outline" onClick={onClose}>Cancel</button>
          <button
            className={`ame-btn ${request.danger ? 'ame-btn-danger' : 'ame-btn-primary'}`}
            onClick={submit}
          >
            {request.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}
