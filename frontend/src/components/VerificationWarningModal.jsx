import { AlertTriangle, ShieldCheck } from 'lucide-react'

export default function VerificationWarningModal({ amount, sellerName, title, onConfirm, onCancel, loading }) {
  return (
    <div className="modal-overlay">
      <div className="modal-container vw-modal">
        <div className="vw-icon">
          <AlertTriangle size={32} strokeWidth={1.5} />
        </div>
        <h2 className="vw-title">Verify This Transaction?</h2>
        <div className="vw-warning">
          <ShieldCheck size={16} />
          <span>Once you verify, you commit to this purchase. Cancel & Refund will no longer be available. Your only protection after verification is opening a dispute.</span>
        </div>
        <div className="vw-details">
          <div className="vw-detail-row">
            <span className="vw-detail-label">Item</span>
            <span className="vw-detail-value">{title}</span>
          </div>
          <div className="vw-detail-row">
            <span className="vw-detail-label">Seller</span>
            <span className="vw-detail-value">{sellerName}</span>
          </div>
          <div className="vw-detail-row">
            <span className="vw-detail-label">Amount</span>
            <span className="vw-detail-value">{amount}</span>
          </div>
        </div>
        <div className="vw-actions">
          <button className="vw-btn vw-btn--cancel" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button className="vw-btn vw-btn--confirm" onClick={onConfirm} disabled={loading}>
            {loading ? 'Verifying…' : 'I Understand, Verify'}
          </button>
        </div>
      </div>
    </div>
  )
}
