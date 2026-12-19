import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, User, Banknote, Clock, Activity, RefreshCw, Scale, MessageSquare, FileText, Briefcase, Star } from 'lucide-react'
import { adminService } from '../../services/adminService'
import { disputeService } from '../../services/disputeService'
import { isEscrowActionable } from '../../utils/disputeActions'
import DisputeActionModal from './DisputeActionModal'

interface DisputeDetailData {
  id: number; order: number; order_number: string; order_status: string
  raised_by: number; reason: string; description: string; status: string; priority: string
  resolution_type: string | null; settled_amount_buyer: string | null; settled_amount_seller: string | null
  resolved_by: number | null; resolved_at: string | null; admin_notes: string; reviewed_by: number | null
  escrow_id: number | null; escrow_amount: string | null; escrow_status: string | null
  buyer_id: number; buyer_email: string; buyer_name: string; buyer_avatar: string | null; buyer_joined: string
  seller_id: number; seller_email: string; seller_name: string; seller_avatar: string | null; seller_joined: string
  seller_business_name: string | null; seller_verification_status: string | null
  seller_overall_rating: number | null; seller_total_reviews: number | null
  evidence: any[]; audit_logs: any[]; escrow_audit_logs: any[]; escrow_timestamps: Record<string, string | null>
  transactions: any[]; conversation_messages: any[] | null
  created_at: string; updated_at: string
}

interface ActionDef {
  action: string; label: string; isDanger?: boolean; isSecondary?: boolean; isWarning?: boolean
}

function statusLabel(s: string) {
  const m: Record<string, string> = { open: 'Open', reviewing: 'Reviewing', resolved: 'Resolved', rejected: 'Rejected' }
  return m[s] || s
}

function priorityLabel(s: string) {
  const m: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }
  return m[s] || s
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const ACTION_MAP: Record<string, ActionDef[]> = {
  open: [
    { action: 'release', label: 'Release to Seller', isSecondary: true },
    { action: 'refund', label: 'Refund Buyer', isDanger: true },
    { action: 'partial_refund', label: 'Partial Refund', isWarning: true },
    { action: 'escalate', label: 'Escalate', isWarning: true },
  ],
  reviewing: [
    { action: 'release', label: 'Release to Seller', isSecondary: true },
    { action: 'refund', label: 'Refund Buyer', isDanger: true },
    { action: 'partial_refund', label: 'Partial Refund', isWarning: true },
    { action: 'escalate', label: 'Escalate', isWarning: true },
  ],
}

const CSS_ACTIONS: Record<string, string> = {
  release: 'ad-rd-action-release', refund: 'ad-rd-action-refund',
  partial_refund: 'ad-rd-action-partial_refund', escalate: 'ad-rd-action-escalate',
}

const ES_STEPS = [
  { key: 'created_at', label: 'Created' },
  { key: 'verification_pending_at', label: 'Verification Pending' },
  { key: 'funded_at', label: 'Funded' },
  { key: 'locked_at', label: 'Locked' },
  { key: 'disputed_at', label: 'Disputed' },
  { key: 'under_review_at', label: 'Under Review' },
  { key: 'released_at', label: 'Released' },
  { key: 'refunded_at', label: 'Refunded' },
  { key: 'settled_at', label: 'Settled' },
  { key: 'cancelled_at', label: 'Cancelled' },
]

function escrowStepStatus(ts: Record<string, string | null>, key: string): 'completed' | 'current' | 'pending' {
  const currentEscrowStatus = ts.disputed_at ? 'disputed' : ts.locked_at ? 'locked' : ts.funded_at ? 'funded' : 'pending'
  const stepOrder = ES_STEPS.map(s => s.key)
  const currentIdx = stepOrder.indexOf(currentEscrowStatus + '_at')
  const stepIdx = stepOrder.indexOf(key)
  if (ts[key]) return 'completed'
  if (stepIdx === currentIdx) return 'current'
  return 'pending'
}

function isImageFile(url?: string) {
  return /\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test((url || '').split('?')[0] ?? '')
}

function EvidenceTile({ ev }: { ev: any }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const isImage = isImageFile(ev.filename || ev.file)

  // Evidence downloads now require the admin's JWT, so the file has to be
  // fetched with the token and shown through an object URL.
  useEffect(() => {
    if (!ev.file) return undefined
    let cancelled = false
    let objectUrl: string | null = null
    disputeService.downloadEvidence(ev.file)
      .then((blob: Blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [ev.file])

  const open = () => {
    if (src) window.open(src, '_blank', 'noopener,noreferrer')
  }

  return (
    <button type="button" className="ad-rd-evidence-item" title={ev.description} onClick={open}>
      {isImage && src ? (
        <img src={src} alt={ev.description || ''} />
      ) : (
        <div className="ad-rd-evidence-file-icon">{failed ? '⚠' : '📄'}</div>
      )}
      <div className="ad-rd-evidence-overlay">
        <div className="ad-rd-evidence-file-name">{ev.submitted_by || 'Unknown'}</div>
      </div>
    </button>
  )
}

export default function DisputeDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [dispute, setDispute] = useState<DisputeDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<ActionDef | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const fetchDispute = useCallback(async () => {
    if (!id) return
    setLoading(true); setError('')
    try {
      const data = await adminService.disputeDetail(parseInt(id)) as DisputeDetailData
      setDispute(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load dispute')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchDispute() }, [fetchDispute])

  const handleAction = useCallback(async (note: string, extra?: Record<string, any>) => {
    if (!id || !actionModal) return
    setActionLoading(actionModal.action)
    setError('')
    try {
      const payload: any = { note }
      if (extra) Object.assign(payload, extra)
      const data = await adminService.disputeAction(parseInt(id), actionModal.action, payload) as DisputeDetailData
      setDispute(data)
      setActionModal(null)
    } catch (e: any) {
      setError(e.message || 'Action failed.')
    } finally { setActionLoading(null) }
  }, [id, actionModal])

  if (loading) return (
    <div className="ad-rd-detail">
      <button className="ad-rd-back-btn" onClick={() => nav('/admin/disputes')}><ArrowLeft size={14} /> Back to Disputes</button>
      <div className="ad-rd-loading"><div className="ad-rd-spinner" /> Loading dispute...</div>
    </div>
  )

  if (error || !dispute) return (
    <div className="ad-rd-detail">
      <button className="ad-rd-back-btn" onClick={() => nav('/admin/disputes')}><ArrowLeft size={14} /> Back to Disputes</button>
      <div className="ad-rd-error">{error || 'Dispute not found'}</div>
    </div>
  )

  const escrowActionable = isEscrowActionable(dispute.escrow_status)
  const availableActions = escrowActionable ? (ACTION_MAP[dispute.status] || []) : []
  const showNoActionsNote = !escrowActionable && (dispute.status === 'open' || dispute.status === 'reviewing')

  return (
    <div className="ad-rd-detail">
      <button className="ad-rd-back-btn" onClick={() => nav('/admin/disputes')}><ArrowLeft size={14} /> Back to Disputes</button>

      <div className="ad-rd-card" style={{ marginBottom: 20 }}>
        <div className="ad-rd-summary">
          <div className="ad-rd-summary-info">
            <h2>Dispute #{dispute.id} · Order {dispute.order_number}</h2>
            <p>{dispute.reason} · Created {formatDate(dispute.created_at)}</p>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ display: 'inline-block' }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#fff' }}>
                {dispute.escrow_amount ? `₦${parseFloat(dispute.escrow_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
              </div>
              <div style={{ marginTop: 4, display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                <span className={`ad-rd-badge ad-rd-priority-${dispute.priority}`}>
                  <span className="ad-rd-dot" />{priorityLabel(dispute.priority)}
                </span>
                <span className={`ad-rd-badge ad-rd-status-${dispute.status}`}>
                  <span className="ad-rd-dot" />{statusLabel(dispute.status)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-rd-detail-actions">
        {availableActions.map((btn) => (
          <button
            key={btn.action}
            className={`ad-rd-action-btn ${CSS_ACTIONS[btn.action] || ''}`}
            onClick={() => setActionModal(btn)}
            disabled={actionLoading === btn.action}
          >
            {actionLoading === btn.action ? 'Processing...' : btn.label}
          </button>
        ))}
        {showNoActionsNote && (
          <span className="ad-rd-actions-note">
            Escrow status is <strong>{dispute.escrow_status}</strong> — no dispute actions are available.
          </span>
        )}
        <button className="ad-rd-action-btn" style={{ background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }} onClick={fetchDispute}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="ad-rd-detail-grid">
        {/* Audit Log Timeline */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Activity size={15} /> Case Timeline</div>
          {(!dispute.audit_logs || dispute.audit_logs.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No actions taken yet.</p>
          ) : (
            <ul className="ad-rd-timeline">
              {dispute.audit_logs.map((log: any) => (
                <li key={log.id} className="ad-rd-timeline-item">
                  <div className="ad-rd-timeline-dot" />
                  <div className="ad-rd-timeline-action">
                    {log.action.replace(/_/g, ' ')}
                    {log.from_status && <span style={{ color: '#64748b' }}> ({log.from_status} → {log.to_status})</span>}
                  </div>
                  {log.note && <div className="ad-rd-timeline-note">{log.note}</div>}
                  <div className="ad-rd-timeline-meta">
                    by {log.performed_by_email || 'System'} · {formatDate(log.created_at)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Escrow Timeline */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Clock size={15} /> Escrow Timeline</div>
          <div className="ad-rd-es-timeline">
            {ES_STEPS.map((step) => {
              const stepStatus = escrowStepStatus(dispute.escrow_timestamps || {}, step.key)
              return (
                <div key={step.key} className="ad-rd-es-step">
                  <div className={`ad-rd-es-step-dot ${stepStatus}`} />
                  <div className="ad-rd-es-step-label">{step.label}</div>
                  <div className="ad-rd-es-step-date">
                    {dispute.escrow_timestamps?.[step.key] ? formatDate(dispute.escrow_timestamps[step.key]!) : '—'}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Chat History */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><MessageSquare size={15} /> Chat History</div>
          {!dispute.conversation_messages || dispute.conversation_messages.length === 0 ? (
            <div className="ad-rd-chat-empty">No chat history available.</div>
          ) : (
            <div className="ad-rd-chat">
              {dispute.conversation_messages.map((msg: any) => (
                <div key={msg.id} className={`ad-rd-chat-msg ${msg.sender === dispute.buyer_name ? 'ad-rd-chat-msg-received' : 'ad-rd-chat-msg-sent'}`}>
                  <div className="ad-rd-chat-msg-sender">{msg.sender}</div>
                  <div>{msg.content}</div>
                  <div className="ad-rd-chat-msg-time">{formatDate(msg.created_at)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Uploaded Evidence */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><FileText size={15} /> Uploaded Evidence ({dispute.evidence?.length || 0})</div>
          {(!dispute.evidence || dispute.evidence.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No evidence uploaded.</p>
          ) : (
            <div className="ad-rd-evidence-grid">
              {dispute.evidence.map((ev: any) => (
                <EvidenceTile key={ev.id} ev={ev} />
              ))}
            </div>
          )}
        </div>

        {/* Transaction History */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Banknote size={15} /> Transaction History</div>
          {(!dispute.transactions || dispute.transactions.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No transactions yet.</p>
          ) : (
            <table className="ad-rd-info-table">
              <thead>
                <tr style={{ borderBottom: '1px solid #334155' }}>
                  <td style={{ color: '#64748b', fontWeight: 600 }}>Type</td>
                  <td style={{ color: '#64748b', fontWeight: 600 }}>Amount</td>
                  <td style={{ color: '#64748b', fontWeight: 600 }}>Reference</td>
                  <td style={{ color: '#64748b', fontWeight: 600 }}>Date</td>
                </tr>
              </thead>
              <tbody>
                {dispute.transactions.map((tx: any) => (
                  <tr key={tx.id}>
                    <td><span className="ad-rd-badge-no-dot" style={{
                      background: tx.type === 'escrow_release' ? 'rgba(16,185,129,0.12)' :
                        tx.type === 'refund' ? 'rgba(59,130,246,0.12)' : 'rgba(148,163,184,0.12)',
                      color: tx.type === 'escrow_release' ? '#10b981' :
                        tx.type === 'refund' ? '#3b82f6' : '#94a3b8',
                      fontSize: 10, padding: '2px 8px',
                    }}>{tx.type.replace(/_/g, ' ')}</span></td>
                    <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>
                      <span style={{ color: tx.type === 'escrow_release' ? '#10b981' : tx.type === 'refund' ? '#3b82f6' : '#94a3b8' }}>
                        {tx.type === 'escrow_release' ? '+' : tx.type === 'refund' ? '+' : ''}₦{parseFloat(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#64748b', fontSize: 11 }}>{tx.reference || '—'}</td>
                    <td style={{ color: '#64748b', fontSize: 11 }}>{formatDate(tx.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Buyer Info */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><User size={15} /> Buyer</div>
          <div className="ad-rd-party">
            <div className="ad-rd-party-avatar">
              {dispute.buyer_avatar ? <img src={dispute.buyer_avatar} alt="" /> : (dispute.buyer_name || '?').charAt(0).toUpperCase()}
            </div>
            <div className="ad-rd-party-info">
              <h3>{dispute.buyer_name}</h3>
              <p>{dispute.buyer_email}</p>
              <div className="ad-rd-party-stats">Joined {formatDate(dispute.buyer_joined)}</div>
            </div>
          </div>
        </div>

        {/* Seller Info */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Briefcase size={15} /> Seller</div>
          <div className="ad-rd-party">
            <div className="ad-rd-party-avatar">
              {dispute.seller_avatar ? <img src={dispute.seller_avatar} alt="" /> : (dispute.seller_name || '?').charAt(0).toUpperCase()}
            </div>
            <div className="ad-rd-party-info">
              <h3>{dispute.seller_name}</h3>
              <p>{dispute.seller_email}</p>
              <div className="ad-rd-party-stats">Joined {formatDate(dispute.seller_joined)}</div>
            </div>
          </div>
          <table className="ad-rd-info-table">
            <tbody>
              <tr><td>Business Name</td><td>{dispute.seller_business_name || '—'}</td></tr>
              <tr><td>Verification</td><td style={{ textTransform: 'capitalize' }}>{dispute.seller_verification_status || '—'}</td></tr>
              <tr><td>Rating</td><td>{dispute.seller_overall_rating != null ? <><Star size={12} style={{ color: '#eab308', verticalAlign: 'middle' }} /> {dispute.seller_overall_rating} ({dispute.seller_total_reviews} reviews)</> : '—'}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Dispute Details */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Scale size={15} /> Dispute Details</div>
          <table className="ad-rd-info-table">
            <tbody>
              <tr><td>Reason</td><td style={{ fontWeight: 500 }}>{dispute.reason}</td></tr>
              <tr><td>Description</td><td>{dispute.description || '—'}</td></tr>
              <tr><td>Status</td><td><span className={`ad-rd-badge ad-rd-status-${dispute.status}`}><span className="ad-rd-dot" />{statusLabel(dispute.status)}</span></td></tr>
              <tr><td>Priority</td><td><span className={`ad-rd-badge ad-rd-priority-${dispute.priority}`}><span className="ad-rd-dot" />{priorityLabel(dispute.priority)}</span></td></tr>
              <tr><td>Resolution</td><td style={{ textTransform: 'capitalize' }}>{dispute.resolution_type ? dispute.resolution_type.replace(/_/g, ' ') : '—'}</td></tr>
              <tr><td>Order</td><td>{dispute.order_number}</td></tr>
              <tr><td>Escrow</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>#{dispute.escrow_id || '—'} · {dispute.escrow_status || '—'}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Moderation Info */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Shield size={15} /> Resolution Info</div>
          <table className="ad-rd-info-table">
            <tbody>
              <tr><td>Admin Notes</td><td>{dispute.admin_notes || '—'}</td></tr>
              <tr><td>Settled (Buyer)</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>{dispute.settled_amount_buyer ? `₦${parseFloat(dispute.settled_amount_buyer).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}</td></tr>
              <tr><td>Settled (Seller)</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>{dispute.settled_amount_seller ? `₦${parseFloat(dispute.settled_amount_seller).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}</td></tr>
              <tr><td>Resolved At</td><td>{formatDate(dispute.resolved_at)}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Timestamps */}
        <div className="ad-rd-card">
          <div className="ad-rd-card-title"><Clock size={15} /> Timestamps</div>
          <table className="ad-rd-info-table">
            <tbody>
              <tr><td>Created</td><td>{formatDate(dispute.created_at)}</td></tr>
              <tr><td>Updated</td><td>{formatDate(dispute.updated_at)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {actionModal && (
        <DisputeActionModal
          action={actionModal.action}
          label={actionModal.label}
          isDanger={actionModal.isDanger ?? false}
          isSecondary={actionModal.isSecondary ?? false}
          isWarning={actionModal.isWarning ?? false}
          escrowAmount={dispute.escrow_amount}
          onSubmit={handleAction}
          onClose={() => setActionModal(null)}
        />
      )}
    </div>
  )
}
