import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, AlertTriangle, Calendar, User, FileText, RefreshCw, CheckCircle, XCircle, Scale, Upload, Trash2 } from 'lucide-react'
import { disputeService } from '../../services'
import { useApp } from '../../context/AppContext'

const DISPUTE_STATUS_STYLES = {
  open:      { bg: '#FEF2F2', color: '#DC2626', label: 'Open' },
  reviewing: { bg: '#FFFBEB', color: '#D97706', label: 'Under Review' },
  resolved:  { bg: '#F0FDF4', color: '#16A34A', label: 'Resolved' },
  rejected:  { bg: '#F1F5F9', color: '#64748B', label: 'Rejected' },
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function getDisplayName(person) {
  if (!person) return '—'
  if (person.first_name) return `${person.first_name} ${person.last_name ?? ''}`.trim()
  return person.email ?? '—'
}

export default function DisputeDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { user } = useApp()
  const [dispute, setDispute] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [actionLoading, setActionLoading] = useState(null)
  const [message, setMessage] = useState({ type: null, text: null })

  const showMessage = (type, text) => {
    setMessage({ type, text })
    setTimeout(() => setMessage({ type: null, text: null }), 4000)
  }

  const fetchDispute = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const data = await disputeService.get(id)
      setDispute(data)
    } catch (err) {
      setError(err?.message ?? 'Failed to load dispute')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchDispute() }, [fetchDispute])

  const handleAssign = async () => {
    setActionLoading('assign')
    try {
      const data = await disputeService.assign(id)
      setDispute(data)
      showMessage('success', 'Dispute assigned for review.')
    } catch (err) {
      showMessage('error', err?.data?.detail ?? err?.message ?? 'Failed to assign.')
    } finally {
      setActionLoading(null)
    }
  }

  const handleResolve = async (resolutionType, settledBuyer, settledSeller) => {
    setActionLoading('resolve')
    try {
      const payload = { resolution_type: resolutionType, admin_notes: '' }
      if (resolutionType === 'split') {
        payload.settled_amount_buyer = settledBuyer
        payload.settled_amount_seller = settledSeller
      }
      const data = await disputeService.resolve(id, payload)
      setDispute(data)
      showMessage('success', 'Dispute resolved.')
    } catch (err) {
      showMessage('error', err?.data?.detail ?? err?.message ?? 'Failed to resolve.')
    } finally {
      setActionLoading(null)
    }
  }

  const handleUploadEvidence = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      showMessage('error', 'File must be under 2MB.')
      return
    }
    setActionLoading('evidence')
    try {
      const fd = new FormData()
      fd.append('file', file)
      await disputeService.uploadEvidence(id, fd)
      showMessage('success', 'Evidence uploaded.')
      fetchDispute()
    } catch (err) {
      showMessage('error', err?.data?.detail ?? err?.message ?? 'Failed to upload.')
    } finally {
      setActionLoading(null)
    }
  }

  const handleDeleteEvidence = async (evId) => {
    try {
      await disputeService.deleteEvidence(evId)
      showMessage('success', 'Evidence deleted.')
      fetchDispute()
    } catch (err) {
      showMessage('error', err?.data?.detail ?? err?.message ?? 'Failed to delete.')
    }
  }

  const isAdmin = user?.is_staff
  const isOpen = dispute?.status === 'open'
  const isReviewing = dispute?.status === 'reviewing'
  const isResolved = dispute?.status === 'resolved' || dispute?.status === 'rejected'

  if (loading) {
    return (
      <div className="page-left">
        <div className="br-loading"><div className="br-spinner" /><span>Loading dispute…</span></div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page-left">
        <div className="br-error">
          <p>{error}</p>
          <button className="br-retry-btn" onClick={fetchDispute}><RefreshCw size={14} /> Retry</button>
        </div>
      </div>
    )
  }

  if (!dispute) {
    return (
      <div className="page-left">
        <div className="br-empty"><h3>Dispute not found</h3></div>
      </div>
    )
  }

  const ds = DISPUTE_STATUS_STYLES[dispute.status] ?? DISPUTE_STATUS_STYLES.open

  return (
    <>
      <div className="page-left">
        <div className="od-detail">
          <button className="br-back-btn" onClick={() => nav('/disputes')}>
            <ArrowLeft size={16} /> Back to disputes
          </button>

          {message.type && (
            <div className={`br-alert br-alert--${message.type}`} style={{ marginBottom: 12 }}>
              <span>{message.text}</span>
              <button className="br-alert-close" onClick={() => setMessage({ type: null, text: null })}>x</button>
            </div>
          )}

          <div className="od-detail-header">
            <div className="od-detail-badges">
              <span className="br-badge" style={{ background: ds.bg, color: ds.color }}>
                {ds.label}
              </span>
            </div>
            <h1 className="od-detail-title">Dispute #{dispute.id}</h1>
            <p className="od-detail-id">Order #{dispute.order}</p>
          </div>

          <div className="od-section">
            <h3 className="od-section-title">Dispute Details</h3>
            <div className="od-info-grid">
              <div className="od-info-item">
                <AlertTriangle size={14} />
                <div>
                  <span className="od-info-label">Reason</span>
                  <span className="od-info-value">{dispute.reason}</span>
                </div>
              </div>
              <div className="od-info-item">
                <User size={14} />
                <div>
                  <span className="od-info-label">Raised By</span>
                  <span className="od-info-value">{getDisplayName(dispute.raised_by)}</span>
                </div>
              </div>
              <div className="od-info-item">
                <Calendar size={14} />
                <div>
                  <span className="od-info-label">Created</span>
                  <span className="od-info-value">{formatDate(dispute.created_at)}</span>
                </div>
              </div>
              {dispute.resolved_at && (
                <div className="od-info-item">
                  <CheckCircle size={14} />
                  <div>
                    <span className="od-info-label">Resolved</span>
                    <span className="od-info-value">{formatDate(dispute.resolved_at)}</span>
                  </div>
                </div>
              )}
              {dispute.reviewed_by && (
                <div className="od-info-item">
                  <User size={14} />
                  <div>
                    <span className="od-info-label">Reviewer</span>
                    <span className="od-info-value">{getDisplayName(dispute.reviewed_by)}</span>
                  </div>
                </div>
              )}
              {dispute.resolution_type && (
                <div className="od-info-item">
                  <CheckCircle size={14} />
                  <div>
                    <span className="od-info-label">Resolution</span>
                    <span className="od-info-value">
                      {dispute.resolution_type === 'full_release' && 'Full Release to Seller'}
                      {dispute.resolution_type === 'full_refund' && 'Full Refund to Buyer'}
                      {dispute.resolution_type === 'split' && `Split (Buyer: ₦${dispute.settled_amount_buyer}, Seller: ₦${dispute.settled_amount_seller})`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {dispute.description && (
            <div className="od-section">
              <h3 className="od-section-title">Description</h3>
              <p style={{ fontSize: 13, lineHeight: 1.5, color: '#444' }}>{dispute.description}</p>
            </div>
          )}

          {dispute.admin_notes && (
            <div className="od-section">
              <h3 className="od-section-title">Admin Notes</h3>
              <p style={{ fontSize: 13, lineHeight: 1.5, color: '#444' }}>{dispute.admin_notes}</p>
            </div>
          )}

          <div className="od-section">
            <h3 className="od-section-title">Evidence</h3>
            {!dispute.evidence || dispute.evidence.length === 0 ? (
              <p style={{ fontSize: 13, color: '#999' }}>No evidence submitted yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {dispute.evidence.map((ev) => (
                  <div key={ev.id} className="od-card" style={{ padding: '8px 12px', cursor: 'default' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <FileText size={14} />
                        <span style={{ marginLeft: 6, fontSize: 13 }}>
                          {ev.filename || (ev.file?.split('?')[0].split('/').pop()) || `Evidence #${ev.id}`}
                        </span>
                        {ev.submitted_by && (
                          <span style={{ marginLeft: 8, fontSize: 11, color: '#999' }}>by {ev.submitted_by}</span>
                        )}
                      </div>
                      {ev.submitted_by === user?.email && !isResolved && (
                        <button className="br-retry-btn" onClick={() => handleDeleteEvidence(ev.id)} style={{ padding: '2px 6px' }}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!isResolved && (
              <div style={{ marginTop: 12 }}>
                <label className="esc-btn esc-btn--ship" style={{ display: 'inline-flex', cursor: 'pointer' }}>
                  <Upload size={14} /> Upload Evidence
                  <input type="file" style={{ display: 'none' }} accept="image/*,.pdf,.doc,.docx,.txt" onChange={handleUploadEvidence} disabled={actionLoading === 'evidence'} />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      <aside className="page-right page-right--panels">
        <div className="esc-card">
          <h3 className="br-side-title">Actions</h3>

          {isAdmin && isOpen && (
            <button className="esc-btn esc-btn--lock" onClick={handleAssign} disabled={actionLoading === 'assign'}>
              {actionLoading === 'assign' ? 'Processing…' : <><Scale size={14} /> Assign to Me (Review)</>}
            </button>
          )}

          {isAdmin && (isOpen || isReviewing) && (
            <>
              <button className="esc-btn esc-btn--release" onClick={() => handleResolve('full_release')} disabled={actionLoading === 'resolve'}>
                <CheckCircle size={14} /> Release to Seller
              </button>
              <button className="esc-btn esc-btn--refund" onClick={() => handleResolve('full_refund')} disabled={actionLoading === 'resolve'}>
                <XCircle size={14} /> Refund Buyer
              </button>
              <button className="esc-btn esc-btn--fund" onClick={() => {
                const buyerAmt = prompt('Amount for buyer:')
                if (!buyerAmt) return
                const sellerAmt = prompt('Amount for seller:')
                if (!sellerAmt) return
                handleResolve('split', buyerAmt, sellerAmt)
              }} disabled={actionLoading === 'resolve'}>
                <Scale size={14} /> Split Funds
              </button>
            </>
          )}

          {!isAdmin && (
            <p className="esc-waiting">
              {isOpen && 'Awaiting admin review…'}
              {isReviewing && 'An admin is reviewing this dispute.'}
              {isResolved && 'This dispute has been resolved.'}
            </p>
          )}
        </div>
      </aside>
    </>
  )
}
