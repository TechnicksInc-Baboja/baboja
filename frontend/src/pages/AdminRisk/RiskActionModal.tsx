import { useState } from 'react'
import { Ban, Lock, Search, CheckCircle, ArrowUpCircle } from 'lucide-react'

interface ActionDef {
  action: string
  label: string
  icon: any
  btnClass: string
  description: string
  preview: string
}

const ACTIONS: Record<string, ActionDef> = {
  suspend: { action: 'suspend', label: 'Suspend Account', icon: Ban, btnClass: 'risk-modal-btn-suspend', description: 'Immediately suspend this user account. They will not be able to log in.', preview: 'User account will be suspended.' },
  lock_wallet: { action: 'lock_wallet', label: 'Lock Wallet', icon: Lock, btnClass: 'risk-modal-btn-lock_wallet', description: 'Lock the user wallet to prevent transactions.', preview: 'Wallet will be locked.' },
  investigate: { action: 'investigate', label: 'Investigate', icon: Search, btnClass: 'risk-modal-btn-investigate', description: 'Flag this user for investigation.', preview: 'Status → Investigating.' },
  mark_safe: { action: 'mark_safe', label: 'Mark Safe', icon: CheckCircle, btnClass: 'risk-modal-btn-mark_safe', description: 'Clear this user of any risk flags.', preview: 'Risk score reset, user marked safe.' },
  escalate: { action: 'escalate', label: 'Escalate', icon: ArrowUpCircle, btnClass: 'risk-modal-btn-escalate', description: 'Escalate to senior admin.', preview: 'Status → Escalated.' },
}

interface Props {
  action: string
  onSubmit: (note: string) => Promise<void>
  onClose: () => void
}

export default function RiskActionModal({ action, onSubmit, onClose }: Props) {
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const def = ACTIONS[action]
  if (!def) return null
  const Icon = def.icon

  const handleSubmit = async () => {
    if (!note || note.length < 10) { setError('Note must be at least 10 characters.'); return }
    setSubmitting(true); setError('')
    try {
      await onSubmit(note)
    } catch (e: any) {
      setError(e.message || 'Action failed.'); setSubmitting(false)
    }
  }

  return (
    <div className="risk-modal-overlay" onClick={onClose}>
      <div className="risk-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} />}
          <h2>{def.label}</h2>
        </div>
        <p>{def.description}</p>
        {error && <div className="risk-modal-error">{error}</div>}
        <div className="risk-modal-preview">{def.preview}</div>
        <label className="risk-modal-label">Admin Note</label>
        <textarea className="risk-modal-textarea" placeholder="Explain the reasoning..." value={note} onChange={(e) => setNote(e.target.value)} disabled={submitting} />
        <div className="risk-modal-actions">
          <button className="risk-modal-btn risk-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button className={`risk-modal-btn ${def.btnClass}`} onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Processing...' : `Confirm ${def.label}`}
          </button>
        </div>
      </div>
    </div>
  )
}
