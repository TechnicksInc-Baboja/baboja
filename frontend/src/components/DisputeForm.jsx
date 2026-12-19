import { useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { disputeService } from '../services'

const DISPUTE_REASONS = [
  'Item not received',
  'Item not as described',
  'Quality issues',
  'Seller unresponsive',
  'Shipping delay',
  'Other',
]

export default function DisputeForm({ orderId, onClose, onSuccess }) {
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!reason) { setError('Please select a reason.'); return }
    if (!description.trim()) { setError('Please provide a description.'); return }
    setLoading(true)
    setError(null)
    try {
      const dispute = await disputeService.create({ order: orderId, reason, description })
      if (files.length > 0) {
        for (const file of files) {
          const fd = new FormData()
          fd.append('file', file)
          await disputeService.uploadEvidence(dispute.id, fd)
        }
      }
      onSuccess(dispute)
    } catch (err) {
      setError(err?.data?.detail || err?.message || 'Failed to open dispute.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-container df-modal">
        <div className="df-header">
          <div className="df-header-icon"><AlertTriangle size={20} /></div>
          <h2>Open Dispute</h2>
          <button className="df-close" onClick={onClose}><X size={18} /></button>
        </div>
        {error && <div className="br-alert br-alert--error">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="df-field">
            <label className="df-label">Reason</label>
            <select className="df-select" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Select a reason…</option>
              {DISPUTE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="df-field">
            <label className="df-label">Description</label>
            <textarea className="df-textarea" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the issue in detail…" />
          </div>
          <div className="df-field">
            <label className="df-label">Evidence (optional, max 5 files, 2MB each)</label>
            <input
              className="df-file"
              type="file"
              multiple
              accept="image/*,.pdf,.doc,.docx,.txt"
              onChange={(e) => {
                const MAX_SIZE = 2 * 1024 * 1024 // 2 MB
                const selected = Array.from(e.target.files).slice(0, 5)
                const oversized = selected.filter((f) => f.size > MAX_SIZE)
                if (oversized.length > 0) {
                  setError(`${oversized.length} file(s) exceed the 2MB limit and were removed.`)
                }
                setFiles(selected.filter((f) => f.size <= MAX_SIZE))
              }}
            />
            {files.length > 0 && <p className="df-file-count">{files.length} file(s) selected</p>}
          </div>
          <div className="df-actions">
            <button type="button" className="vw-btn vw-btn--cancel" onClick={onClose} disabled={loading}>Cancel</button>
            <button type="submit" className="vw-btn vw-btn--confirm" disabled={loading}>
              {loading ? 'Submitting…' : 'Open Dispute'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
