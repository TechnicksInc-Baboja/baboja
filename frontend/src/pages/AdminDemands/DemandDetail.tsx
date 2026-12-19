import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, User, Banknote, Clock, Image as ImageIcon, Activity, RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import DemandActionModal from './DemandActionModal'

interface DemandDetailData {
  id: number; title: string; description: string; budget: string; quantity: number
  location: string; urgency: string; status: string; moderation_status: string
  is_public: boolean; total_views: number; negotiation_status: string; tags: string
  buyer_id: number; buyer_email: string; buyer_name: string; buyer_avatar: string | null; buyer_joined: string
  category: number; category_name: string
  reviewed_by: number | null; reviewed_by_email: string | null; reviewed_at: string | null; moderation_note: string
  moderation_actions: any[]; images: any[]; offers_count: number
  created_at: string; updated_at: string
}

interface ActionDef {
  action: string; label: string; isDanger?: boolean; isWarning?: boolean
}

function modLabel(s: string) {
  const m: Record<string, string> = {
    pending_review: 'Pending Review', approved: 'Approved', rejected: 'Rejected',
    revision_requested: 'Revision Requested', flagged: 'Flagged', hidden: 'Hidden',
  }
  return m[s] || s
}

function statusLabel(s: string) {
  const m: Record<string, string> = { open: 'Open', matched: 'Matched', accepted: 'Accepted', completed: 'Completed', cancelled: 'Cancelled' }
  return m[s] || s
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const ACTION_MAP: Record<string, ActionDef[]> = {
  pending_review: [
    { action: 'approve', label: 'Approve Demand' },
    { action: 'reject', label: 'Reject Demand', isDanger: true },
    { action: 'request_revision', label: 'Request Revision', isWarning: true },
    { action: 'flag', label: 'Flag Demand' },
    { action: 'hide', label: 'Hide Demand' },
  ],
  approved: [
    { action: 'flag', label: 'Flag Demand' },
    { action: 'hide', label: 'Hide Demand' },
  ],
  revision_requested: [
    { action: 'approve', label: 'Approve Demand' },
    { action: 'reject', label: 'Reject Demand', isDanger: true },
    { action: 'flag', label: 'Flag Demand' },
    { action: 'hide', label: 'Hide Demand' },
  ],
  flagged: [
    { action: 'approve', label: 'Approve Demand' },
    { action: 'reject', label: 'Reject Demand', isDanger: true },
    { action: 'request_revision', label: 'Request Revision', isWarning: true },
    { action: 'hide', label: 'Hide Demand' },
  ],
}

const CSS_ACTIONS: Record<string, string> = {
  approve: 'ad-dm-action-approve', reject: 'ad-dm-action-reject',
  request_revision: 'ad-dm-action-request_revision', flag: 'ad-dm-action-flag', hide: 'ad-dm-action-hide',
}

export default function DemandDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [demand, setDemand] = useState<DemandDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<ActionDef | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const fetchDemand = useCallback(async () => {
    if (!id) return
    setLoading(true); setError('')
    try {
      const data = await adminService.demandDetail(parseInt(id)) as DemandDetailData
      setDemand(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load demand')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchDemand() }, [fetchDemand])

  const handleAction = useCallback(async (note: string) => {
    if (!id || !actionModal) return
    setActionLoading(actionModal.action)
    setError('')
    try {
      const data = await adminService.demandAction(parseInt(id), actionModal.action, { note }) as DemandDetailData
      setDemand(data)
      setActionModal(null)
    } catch (e: any) {
      // Page-level `error` replaces the whole detail view, so hand the message
      // to the modal instead: it stays open and re-enables for a retry.
      throw new Error(e.message || 'Action failed.')
    } finally { setActionLoading(null) }
  }, [id, actionModal])

  if (loading) return (
    <div className="ad-dm-detail">
      <button className="ad-dm-back-btn" onClick={() => nav('/admin/demands')}><ArrowLeft size={14} /> Back to Demands</button>
      <div className="ad-dm-loading"><div className="ad-dm-spinner" /> Loading demand...</div>
    </div>
  )

  if (error || !demand) return (
    <div className="ad-dm-detail">
      <button className="ad-dm-back-btn" onClick={() => nav('/admin/demands')}><ArrowLeft size={14} /> Back to Demands</button>
      <div className="ad-dm-error">{error || 'Demand not found'}</div>
    </div>
  )

  const availableActions = ACTION_MAP[demand.moderation_status] || []

  return (
    <div className="ad-dm-detail">
      <button className="ad-dm-back-btn" onClick={() => nav('/admin/demands')}><ArrowLeft size={14} /> Back to Demands</button>

      <div className="ad-dm-card" style={{ marginBottom: 20 }}>
        <div className="ad-dm-summary">
          <div className="ad-dm-summary-info">
            <h2>Demand #{demand.id} · {demand.title}</h2>
            <p>Created {formatDate(demand.created_at)} · {demand.offers_count} offers · {demand.total_views} views</p>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div className="ad-dm-header-left" style={{ display: 'inline-block' }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#fff' }}>₦{parseFloat(demand.budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div style={{ marginTop: 4 }}>
                <span className={`ad-dm-badge ad-dm-mod-${demand.moderation_status}`}>
                  <span className="ad-dm-dot" />{modLabel(demand.moderation_status)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-dm-detail-actions">
        {availableActions.map((btn) => (
          <button
            key={btn.action}
            className={`ad-dm-action-btn ${CSS_ACTIONS[btn.action] || ''}`}
            onClick={() => setActionModal(btn)}
            disabled={actionLoading === btn.action}
          >
            {actionLoading === btn.action ? 'Processing...' : btn.label}
          </button>
        ))}
        <button className="ad-dm-action-btn" style={{ background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }} onClick={fetchDemand}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="ad-dm-detail-grid">
        {/* Moderation History Timeline */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><Activity size={15} /> Moderation History</div>
          {(!demand.moderation_actions || demand.moderation_actions.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No moderation actions yet.</p>
          ) : (
            <ul className="ad-dm-timeline">
              {demand.moderation_actions.map((log: any) => (
                <li key={log.id} className="ad-dm-timeline-item">
                  <div className="ad-dm-timeline-dot" />
                  <div className="ad-dm-timeline-action">
                    {log.action.replace(/_/g, ' ')}
                    {log.from_status && <span style={{ color: '#64748b' }}> ({log.from_status.replace(/_/g, ' ')} → {log.to_status.replace(/_/g, ' ')})</span>}
                  </div>
                  {log.note && <div className="ad-dm-timeline-note">{log.note}</div>}
                  <div className="ad-dm-timeline-meta">
                    by {log.performed_by_email || 'System'} · {formatDate(log.created_at)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Demand Details */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><Banknote size={15} /> Demand Details</div>
          <table className="ad-dm-info-table">
            <tbody>
              <tr><td>Title</td><td style={{ fontWeight: 500 }}>{demand.title}</td></tr>
              <tr><td>Description</td><td>{demand.description || '—'}</td></tr>
              <tr><td>Budget</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>₦{parseFloat(demand.budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              <tr><td>Quantity</td><td>{demand.quantity}</td></tr>
              <tr><td>Category</td><td>{demand.category_name}</td></tr>
              <tr><td>Location</td><td>{demand.location || '—'}</td></tr>
              <tr><td>Urgency</td><td style={{ textTransform: 'capitalize' }}>{demand.urgency}</td></tr>
              <tr><td>Demand Status</td><td><span className={`ad-dm-status-demand ad-dm-status-${demand.status}`}>{statusLabel(demand.status)}</span></td></tr>
              <tr><td>Negotiation</td><td style={{ textTransform: 'capitalize' }}>{demand.negotiation_status.replace(/_/g, ' ')}</td></tr>
              <tr><td>Public</td><td>{demand.is_public ? 'Yes' : 'No'}</td></tr>
              <tr><td>Tags</td><td>{demand.tags || '—'}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Buyer Info */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><User size={15} /> Buyer Info</div>
          <div className="ad-dm-party">
            <div className="ad-dm-party-avatar">
              {demand.buyer_avatar ? <img src={demand.buyer_avatar} alt="" /> : demand.buyer_name.charAt(0).toUpperCase()}
            </div>
            <div className="ad-dm-party-info">
              <h3>{demand.buyer_name}</h3>
              <p>{demand.buyer_email}</p>
              <div className="ad-dm-party-stats">Joined {formatDate(demand.buyer_joined)}</div>
            </div>
          </div>
        </div>

        {/* Images */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><ImageIcon size={15} /> Images ({demand.images?.length || 0})</div>
          {(!demand.images || demand.images.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No images.</p>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {demand.images.map((img: any) => (
                <img
                  key={img.id}
                  src={img.image}
                  alt={img.alt_text || ''}
                  style={{ width: 100, height: 100, objectFit: 'cover', borderRadius: 8, border: '1px solid #334155' }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Moderation Info */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><Shield size={15} /> Moderation Info</div>
          <table className="ad-dm-info-table">
            <tbody>
              <tr><td>Moderation Status</td><td><span className={`ad-dm-badge ad-dm-mod-${demand.moderation_status}`}><span className="ad-dm-dot" />{modLabel(demand.moderation_status)}</span></td></tr>
              <tr><td>Last Note</td><td>{demand.moderation_note || '—'}</td></tr>
              <tr><td>Reviewed By</td><td>{demand.reviewed_by_email || '—'}</td></tr>
              <tr><td>Reviewed At</td><td>{formatDate(demand.reviewed_at)}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Timestamps */}
        <div className="ad-dm-card">
          <div className="ad-dm-card-title"><Clock size={15} /> Timestamps</div>
          <table className="ad-dm-info-table">
            <tbody>
              <tr><td>Created</td><td>{formatDate(demand.created_at)}</td></tr>
              <tr><td>Updated</td><td>{formatDate(demand.updated_at)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {actionModal && (
        <DemandActionModal
          action={actionModal.action}
          label={actionModal.label}
          isDanger={actionModal.isDanger ?? false}
          isWarning={actionModal.isWarning ?? false}
          onSubmit={handleAction}
          onClose={() => setActionModal(null)}
        />
      )}
    </div>
  )
}
