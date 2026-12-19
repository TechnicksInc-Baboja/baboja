import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, User, Banknote, Clock, Activity, RefreshCw, Briefcase, Star } from 'lucide-react'
import { adminService } from '../../services/adminService'
import OfferActionModal from './OfferActionModal'

interface OfferDetailData {
  id: number
  offered_price: string
  message: string
  delivery_days: number
  warranty_info: string
  status: string
  moderation_status: string
  moderation_note: string
  seller_id: number
  seller_email: string
  seller_name: string
  seller_avatar: string | null
  seller_joined: string
  seller_business_name: string | null
  seller_verification_status: string | null
  seller_overall_rating: number | null
  seller_total_reviews: number | null
  buyer_request_id: number | null
  buyer_request_title: string | null
  buyer_request_description: string | null
  buyer_request_budget: string | null
  buyer_request_status: string | null
  reviewed_by: number | null
  reviewed_by_email: string | null
  reviewed_at: string | null
  moderation_actions: any[]
  created_at: string
  updated_at: string
}

interface ActionDef {
  action: string; label: string; isDanger?: boolean; isWarning?: boolean
}

function modLabel(s: string) {
  const m: Record<string, string> = {
    pending_review: 'Pending Review', approved: 'Approved', rejected: 'Rejected',
    flagged: 'Flagged', escalated: 'Escalated',
  }
  return m[s] || s
}

function statusLabel(s: string) {
  const m: Record<string, string> = { pending: 'Pending', accepted: 'Accepted', rejected: 'Rejected', expired: 'Expired', withdrawn: 'Withdrawn' }
  return m[s] || s
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const ACTION_MAP: Record<string, ActionDef[]> = {
  pending_review: [
    { action: 'approve', label: 'Approve Offer' },
    { action: 'reject', label: 'Reject Offer', isDanger: true },
    { action: 'flag', label: 'Flag Offer' },
    { action: 'escalate', label: 'Escalate Offer', isWarning: true },
  ],
  approved: [
    { action: 'flag', label: 'Flag Offer' },
    { action: 'escalate', label: 'Escalate Offer', isWarning: true },
  ],
  flagged: [
    { action: 'approve', label: 'Approve Offer' },
    { action: 'reject', label: 'Reject Offer', isDanger: true },
    { action: 'escalate', label: 'Escalate Offer', isWarning: true },
  ],
}

const CSS_ACTIONS: Record<string, string> = {
  approve: 'ad-of-action-approve', reject: 'ad-of-action-reject',
  flag: 'ad-of-action-flag', escalate: 'ad-of-action-escalate',
}

export default function OfferDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [offer, setOffer] = useState<OfferDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<ActionDef | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const fetchOffer = useCallback(async () => {
    if (!id) return
    setLoading(true); setError('')
    try {
      const data = await adminService.offerDetail(parseInt(id)) as OfferDetailData
      setOffer(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load offer')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchOffer() }, [fetchOffer])

  const handleAction = useCallback(async (note: string) => {
    if (!id || !actionModal) return
    setActionLoading(actionModal.action)
    setError('')
    try {
      const data = await adminService.offerAction(parseInt(id), actionModal.action, { note }) as OfferDetailData
      setOffer(data)
      setActionModal(null)
    } catch (e: any) {
      // Page-level `error` replaces the whole detail view, so hand the message
      // to the modal instead: it stays open and re-enables for a retry.
      throw new Error(e.message || 'Action failed.')
    } finally { setActionLoading(null) }
  }, [id, actionModal])

  if (loading) return (
    <div className="ad-of-detail">
      <button className="ad-of-back-btn" onClick={() => nav('/admin/offers')}><ArrowLeft size={14} /> Back to Offers</button>
      <div className="ad-of-loading"><div className="ad-of-spinner" /> Loading offer...</div>
    </div>
  )

  if (error || !offer) return (
    <div className="ad-of-detail">
      <button className="ad-of-back-btn" onClick={() => nav('/admin/offers')}><ArrowLeft size={14} /> Back to Offers</button>
      <div className="ad-of-error">{error || 'Offer not found'}</div>
    </div>
  )

  const availableActions = ACTION_MAP[offer.moderation_status] || []

  return (
    <div className="ad-of-detail">
      <button className="ad-of-back-btn" onClick={() => nav('/admin/offers')}><ArrowLeft size={14} /> Back to Offers</button>

      <div className="ad-of-card" style={{ marginBottom: 20 }}>
        <div className="ad-of-summary">
          <div className="ad-of-summary-info">
            <h2>Offer #{offer.id} · {offer.buyer_request_title || 'No demand'}</h2>
            <p>Seller: {offer.seller_name} · Created {formatDate(offer.created_at)}</p>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ display: 'inline-block' }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#fff' }}>₦{parseFloat(offer.offered_price).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div style={{ marginTop: 4 }}>
                <span className={`ad-of-badge ad-of-mod-${offer.moderation_status}`}>
                  <span className="ad-of-dot" />{modLabel(offer.moderation_status)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-of-detail-actions">
        {availableActions.map((btn) => (
          <button
            key={btn.action}
            className={`ad-of-action-btn ${CSS_ACTIONS[btn.action] || ''}`}
            onClick={() => setActionModal(btn)}
            disabled={actionLoading === btn.action}
          >
            {actionLoading === btn.action ? 'Processing...' : btn.label}
          </button>
        ))}
        <button className="ad-of-action-btn" style={{ background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }} onClick={fetchOffer}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="ad-of-detail-grid">
        {/* Moderation History Timeline */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><Activity size={15} /> Moderation History</div>
          {(!offer.moderation_actions || offer.moderation_actions.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No moderation actions yet.</p>
          ) : (
            <ul className="ad-of-timeline">
              {offer.moderation_actions.map((log: any) => (
                <li key={log.id} className="ad-of-timeline-item">
                  <div className="ad-of-timeline-dot" />
                  <div className="ad-of-timeline-action">
                    {log.action.replace(/_/g, ' ')}
                    {log.from_status && <span style={{ color: '#64748b' }}> ({log.from_status.replace(/_/g, ' ')} → {log.to_status.replace(/_/g, ' ')})</span>}
                  </div>
                  {log.note && <div className="ad-of-timeline-note">{log.note}</div>}
                  <div className="ad-of-timeline-meta">
                    by {log.performed_by_email || 'System'} · {formatDate(log.created_at)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Seller Profile */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><User size={15} /> Seller Profile</div>
          <div className="ad-of-party">
            <div className="ad-of-party-avatar">
              {offer.seller_avatar ? <img src={offer.seller_avatar} alt="" /> : offer.seller_name.charAt(0).toUpperCase()}
            </div>
            <div className="ad-of-party-info">
              <h3>{offer.seller_name}</h3>
              <p>{offer.seller_email}</p>
              <div className="ad-of-party-stats">Joined {formatDate(offer.seller_joined)}</div>
            </div>
          </div>
          <table className="ad-of-info-table">
            <tbody>
              <tr><td>Business Name</td><td>{offer.seller_business_name || '—'}</td></tr>
              <tr><td>Verification</td><td style={{ textTransform: 'capitalize' }}>{offer.seller_verification_status || '—'}</td></tr>
              <tr><td>Rating</td><td>{offer.seller_overall_rating != null ? <><Star size={12} style={{ color: '#eab308', verticalAlign: 'middle' }} /> {offer.seller_overall_rating} ({offer.seller_total_reviews} reviews)</> : '—'}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Buyer Demand Context */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><Briefcase size={15} /> Buyer Demand Context</div>
          {offer.buyer_request_id ? (
            <table className="ad-of-info-table">
              <tbody>
                <tr><td>Title</td><td style={{ fontWeight: 500 }}>{offer.buyer_request_title}</td></tr>
                <tr><td>Description</td><td>{offer.buyer_request_description || '—'}</td></tr>
                <tr><td>Budget</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>₦{parseFloat(offer.buyer_request_budget || '0').toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Demand Status</td><td style={{ textTransform: 'capitalize' }}>{offer.buyer_request_status || '—'}</td></tr>
              </tbody>
            </table>
          ) : (
            <p style={{ color: '#64748b', fontSize: 13 }}>No buyer request associated with this offer.</p>
          )}
        </div>

        {/* Offer Details */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><Banknote size={15} /> Offer Details</div>
          <table className="ad-of-info-table">
            <tbody>
              <tr><td>Offered Price</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>₦{parseFloat(offer.offered_price).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              <tr><td>Delivery Days</td><td>{offer.delivery_days} days</td></tr>
              <tr><td>Message</td><td>{offer.message || '—'}</td></tr>
              <tr><td>Warranty</td><td>{offer.warranty_info || '—'}</td></tr>
              <tr><td>Offer Status</td><td><span className={`ad-of-status-offer ad-of-status-${offer.status}`}>{statusLabel(offer.status)}</span></td></tr>
            </tbody>
          </table>
        </div>

        {/* Moderation Info */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><Shield size={15} /> Moderation Info</div>
          <table className="ad-of-info-table">
            <tbody>
              <tr><td>Moderation Status</td><td><span className={`ad-of-badge ad-of-mod-${offer.moderation_status}`}><span className="ad-of-dot" />{modLabel(offer.moderation_status)}</span></td></tr>
              <tr><td>Last Note</td><td>{offer.moderation_note || '—'}</td></tr>
              <tr><td>Reviewed By</td><td>{offer.reviewed_by_email || '—'}</td></tr>
              <tr><td>Reviewed At</td><td>{formatDate(offer.reviewed_at)}</td></tr>
            </tbody>
          </table>
        </div>

        {/* Timestamps */}
        <div className="ad-of-card">
          <div className="ad-of-card-title"><Clock size={15} /> Timestamps</div>
          <table className="ad-of-info-table">
            <tbody>
              <tr><td>Created</td><td>{formatDate(offer.created_at)}</td></tr>
              <tr><td>Updated</td><td>{formatDate(offer.updated_at)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {actionModal && (
        <OfferActionModal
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
