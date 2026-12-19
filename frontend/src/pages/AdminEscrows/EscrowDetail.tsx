import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Activity, Banknote, Shield, Clock, User, Briefcase, RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import EscrowActionModal from './EscrowActionModal'

interface EscrowDetailData {
  id: number; order: number; order_number: string; order_status: string
  amount: string; status: string
  buyer_id: number; buyer_email: string; buyer_name: string; buyer_avatar: string | null; buyer_joined: string; buyer_wallet_balance: string
  seller_id: number; seller_email: string; seller_name: string; seller_avatar: string | null; seller_joined: string
  seller_business_name: string | null; seller_verification_status: string | null; seller_wallet_balance: string
  offer_id: number | null; offer_price: string | null; offer_status: string | null; offer_created: string | null
  buyer_request_id: number | null; buyer_request_title: string | null; buyer_request_budget: string | null; buyer_request_status: string | null
  buyer_verified_at: string | null; seller_verified_at: string | null
  verification_pending_at: string | null; funded_at: string | null; locked_at: string | null
  disputed_at: string | null; under_review_at: string | null
  released_at: string | null; refunded_at: string | null; settled_at: string | null; cancelled_at: string | null
  settled_amount_buyer: string | null; settled_amount_seller: string | null
  audit_logs: any[]; ledger: any[]; transactions: any[]
  created_at: string; updated_at: string
}

interface ActionDef {
  action: string; label: string; isDanger?: boolean; isWarning?: boolean
}

const STATUS_LABEL_MAP: Record<string, string> = {
  pending: 'Pending', verification_pending: 'Verification Pending', verified: 'Verified',
  funded: 'Funded', locked: 'Locked', disputed: 'Disputed', under_review: 'Under Review',
  released: 'Released', refunded: 'Refunded', settled: 'Settled', cancelled: 'Cancelled',
}

function statusLabel(s: string) {
  return STATUS_LABEL_MAP[s] || s
}

function txTypeLabel(t: string) {
  const m: Record<string, string> = {
    deposit: 'Deposit', withdrawal: 'Withdrawal', escrow_lock: 'Escrow Lock',
    escrow_release: 'Escrow Release', refund: 'Refund', commission: 'Commission',
    admin_credit: 'Admin Credit', admin_debit: 'Admin Debit',
    contact_fee_debit: 'Contact Fee', contact_fee_credit: 'Contact Fee Received',
  }
  return m[t] || t
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const ACTION_MAP: Record<string, ActionDef[]> = {
  pending: [
    { action: 'cancel', label: 'Cancel Escrow', isDanger: true },
  ],
  verification_pending: [
    { action: 'cancel', label: 'Cancel Escrow', isDanger: true },
  ],
  verified: [
    { action: 'freeze', label: 'Freeze Escrow' },
    { action: 'cancel', label: 'Cancel Escrow', isDanger: true },
  ],
  funded: [
    { action: 'refund', label: 'Refund to Buyer', isWarning: true },
    { action: 'freeze', label: 'Freeze Escrow' },
  ],
  locked: [
    { action: 'release', label: 'Release to Seller' },
    { action: 'refund', label: 'Refund to Buyer', isWarning: true },
    { action: 'freeze', label: 'Freeze Escrow' },
  ],
  disputed: [
    { action: 'refund', label: 'Refund to Buyer', isWarning: true },
    { action: 'freeze', label: 'Freeze Escrow' },
    { action: 'escalate', label: 'Escalate to Review' },
  ],
  under_review: [
    { action: 'release', label: 'Release to Seller' },
    { action: 'refund', label: 'Refund to Buyer', isWarning: true },
  ],
}

const CSS_ACTIONS: Record<string, string> = {
  release: 'ad-es-action-release', refund: 'ad-es-action-refund',
  freeze: 'ad-es-action-freeze', cancel: 'ad-es-action-cancel', escalate: 'ad-es-action-escalate',
}

export default function EscrowDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [escrow, setEscrow] = useState<EscrowDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<ActionDef | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  const fetchEscrow = useCallback(async () => {
    if (!id) return
    setLoading(true); setError('')
    try {
      const data = await adminService.escrowDetail(parseInt(id)) as EscrowDetailData
      setEscrow(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load escrow')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchEscrow() }, [fetchEscrow])

  const handleAction = useCallback(async (reason: string) => {
    if (!id || !actionModal) return
    setActionLoading(actionModal.action)
    setActionError('')
    try {
      const data = await adminService.escrowAction(parseInt(id), actionModal.action, { reason }) as EscrowDetailData
      setEscrow(data)
      setActionModal(null)
    } catch (e: any) {
      const msg = e.message || 'Action failed.'
      setActionError(msg)
      // Rethrow so the modal can reset its submitting state and stay open
      // for a retry instead of getting stuck in "Processing...".
      throw new Error(msg)
    } finally { setActionLoading(null) }
  }, [id, actionModal])

  if (loading) return (
    <div className="ad-es-detail">
      <button className="ad-es-back-btn" onClick={() => nav('/admin/escrows')}><ArrowLeft size={14} /> Back to Escrows</button>
      <div className="ad-es-loading"><div className="ad-es-spinner" /> Loading escrow...</div>
    </div>
  )

  if (error || !escrow) return (
    <div className="ad-es-detail">
      <button className="ad-es-back-btn" onClick={() => nav('/admin/escrows')}><ArrowLeft size={14} /> Back to Escrows</button>
      <div className="ad-es-error">{error || 'Escrow not found'}</div>
    </div>
  )

  // An escrow frozen before it was funded can only be cancelled: release and
  // refund both require money that was never deposited.
  const availableActions = escrow.status === 'under_review' && !escrow.funded_at
    ? [{ action: 'cancel', label: 'Cancel Escrow', isDanger: true }]
    : (ACTION_MAP[escrow.status] || [])

  return (
    <div className="ad-es-detail">
      <button className="ad-es-back-btn" onClick={() => nav('/admin/escrows')}><ArrowLeft size={14} /> Back to Escrows</button>

      {/* Summary Card */}
      <div className="ad-es-card" style={{ marginBottom: 20 }}>
        <div className="ad-es-summary">
          <div className="ad-es-summary-info">
            <h2>Escrow #{escrow.id} · Order {escrow.order_number}</h2>
            <p>Created {formatDate(escrow.created_at)}</p>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div className="ad-es-header-stat-value">₦{parseFloat(escrow.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div style={{ marginTop: 4 }}>
              <span className={`ad-es-status-badge ad-es-status-${escrow.status}`}>
                <span className="ad-es-status-dot" />{statusLabel(escrow.status)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="ad-es-detail-actions">
        {availableActions.map((btn) => (
          <button
            key={btn.action}
            className={`ad-es-action-btn ${CSS_ACTIONS[btn.action] || ''}`}
            onClick={() => setActionModal(btn)}
            disabled={actionLoading === btn.action}
          >
            {actionLoading === btn.action ? 'Processing...' : btn.label}
          </button>
        ))}
        <button className="ad-es-action-btn" style={{ background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }} onClick={fetchEscrow}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {actionError && (
        <div className="ad-es-error" style={{ marginBottom: 20 }}>{actionError}</div>
      )}

      <div className="ad-es-detail-grid">
        {/* Status Timeline */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Activity size={15} /> Escrow Timeline</div>
          {escrow.audit_logs.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No audit records yet.</p>
          ) : (
            <ul className="ad-es-timeline">
              {escrow.audit_logs.map((log: any) => (
                <li key={log.id} className="ad-es-timeline-item">
                  <div className="ad-es-timeline-dot" />
                  <div className="ad-es-timeline-action">{log.action}</div>
                  {log.from_status && log.to_status && (
                    <div className="ad-es-timeline-caption">
                      {statusLabel(log.from_status)} → {statusLabel(log.to_status)}
                    </div>
                  )}
                  {log.details?.reason && <div className="ad-es-timeline-reason">{log.details.reason}</div>}
                  <div className="ad-es-timeline-meta">
                    by {log.performed_by_email || 'System'} · {formatDate(log.created_at)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Transaction History */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Banknote size={15} /> Transaction History</div>
          {(!escrow.transactions || escrow.transactions.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No transactions yet.</p>
          ) : (
            <table className="ad-es-info-table">
              <thead>
                <tr>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Type</th>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Amount</th>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Date</th>
                </tr>
              </thead>
              <tbody>
                {escrow.transactions.map((tx: any) => (
                  <tr key={tx.id}>
                    <td style={{ fontSize: 12 }}>{txTypeLabel(tx.type)}</td>
                    <td style={{ fontSize: 12, fontFamily: "'SF Mono','Cascadia Code',monospace", color: (tx.type === 'escrow_release' || tx.type === 'refund' || tx.type === 'commission' || tx.type === 'admin_credit') ? '#10b981' : '#ef4444' }}>
                      {(tx.type === 'escrow_release' || tx.type === 'refund' || tx.type === 'commission' || tx.type === 'admin_credit') ? '+' : '-'}₦{parseFloat(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ fontSize: 11, color: '#64748b' }}>{formatDate(tx.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Buyer Info */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><User size={15} /> Buyer Info</div>
          <div className="ad-es-party">
            <div className="ad-es-party-avatar">
              {escrow.buyer_avatar ? <img src={escrow.buyer_avatar} alt="" /> : escrow.buyer_name.charAt(0).toUpperCase()}
            </div>
            <div className="ad-es-party-info">
              <h3>{escrow.buyer_name}</h3>
              <p>{escrow.buyer_email}</p>
              <div className="ad-es-party-stats">Joined {formatDate(escrow.buyer_joined)} · Wallet: ₦{parseFloat(escrow.buyer_wallet_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            </div>
          </div>
        </div>

        {/* Seller Info */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Briefcase size={15} /> Seller Info</div>
          <div className="ad-es-party">
            <div className="ad-es-party-avatar" style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
              {escrow.seller_avatar ? <img src={escrow.seller_avatar} alt="" /> : escrow.seller_name.charAt(0).toUpperCase()}
            </div>
            <div className="ad-es-party-info">
              <h3>{escrow.seller_name}</h3>
              <p>{escrow.seller_email}</p>
              <div className="ad-es-party-stats">
                Joined {formatDate(escrow.seller_joined)} · Wallet: ₦{parseFloat(escrow.seller_wallet_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                {escrow.seller_business_name && <> · {escrow.seller_business_name}</>}
                {escrow.seller_verification_status && <> · Verification: {escrow.seller_verification_status}</>}
              </div>
            </div>
          </div>
        </div>

        {/* Related Offer */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Shield size={15} /> Related Offer</div>
          {escrow.offer_id ? (
            <table className="ad-es-info-table">
              <tbody>
                <tr><td>Offer ID</td><td>#{escrow.offer_id}</td></tr>
                <tr><td>Price</td><td>₦{escrow.offer_price ? parseFloat(escrow.offer_price).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—'}</td></tr>
                <tr><td>Status</td><td>{escrow.offer_status || '—'}</td></tr>
                <tr><td>Created</td><td>{formatDate(escrow.offer_created)}</td></tr>
              </tbody>
            </table>
          ) : (
            <p style={{ color: '#64748b', fontSize: 13 }}>No offer linked.</p>
          )}
        </div>

        {/* Related Demand */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Activity size={15} /> Related Demand</div>
          {escrow.buyer_request_id ? (
            <table className="ad-es-info-table">
              <tbody>
                <tr><td>Demand ID</td><td>#{escrow.buyer_request_id}</td></tr>
                <tr><td>Title</td><td>{escrow.buyer_request_title || '—'}</td></tr>
                <tr><td>Budget</td><td>₦{escrow.buyer_request_budget ? parseFloat(escrow.buyer_request_budget).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—'}</td></tr>
                <tr><td>Status</td><td>{escrow.buyer_request_status || '—'}</td></tr>
              </tbody>
            </table>
          ) : (
            <p style={{ color: '#64748b', fontSize: 13 }}>No demand linked.</p>
          )}
        </div>

        {/* Status Details */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Clock size={15} /> Status Details</div>
          <table className="ad-es-info-table">
            <tbody>
              <tr><td>Created</td><td>{formatDate(escrow.created_at)}</td></tr>
              <tr><td>Updated</td><td>{formatDate(escrow.updated_at)}</td></tr>
              {escrow.verification_pending_at && <tr><td>Verification Pending</td><td>{formatDate(escrow.verification_pending_at)}</td></tr>}
              {escrow.buyer_verified_at && <tr><td>Buyer Verified</td><td>{formatDate(escrow.buyer_verified_at)}</td></tr>}
              {escrow.seller_verified_at && <tr><td>Seller Verified</td><td>{formatDate(escrow.seller_verified_at)}</td></tr>}
              {escrow.funded_at && <tr><td>Funded</td><td>{formatDate(escrow.funded_at)}</td></tr>}
              {escrow.locked_at && <tr><td>Locked</td><td>{formatDate(escrow.locked_at)}</td></tr>}
              {escrow.disputed_at && <tr><td>Disputed</td><td>{formatDate(escrow.disputed_at)}</td></tr>}
              {escrow.under_review_at && <tr><td>Under Review</td><td>{formatDate(escrow.under_review_at)}</td></tr>}
              {escrow.released_at && <tr><td>Released</td><td>{formatDate(escrow.released_at)}</td></tr>}
              {escrow.refunded_at && <tr><td>Refunded</td><td>{formatDate(escrow.refunded_at)}</td></tr>}
              {escrow.settled_at && <tr><td>Settled</td><td>{formatDate(escrow.settled_at)}</td></tr>}
              {escrow.cancelled_at && <tr><td>Cancelled</td><td>{formatDate(escrow.cancelled_at)}</td></tr>}
              {escrow.settled_amount_buyer && <tr><td>Settled (Buyer)</td><td>₦{parseFloat(escrow.settled_amount_buyer).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>}
              {escrow.settled_amount_seller && <tr><td>Settled (Seller)</td><td>₦{parseFloat(escrow.settled_amount_seller).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Ledger */}
        <div className="ad-es-card">
          <div className="ad-es-card-title"><Banknote size={15} /> Ledger Entries</div>
          {(!escrow.ledger || escrow.ledger.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No ledger entries yet.</p>
          ) : (
            <table className="ad-es-info-table">
              <thead>
                <tr>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Party</th>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Type</th>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Amount</th>
                  <th style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, padding: '8px 12px', textAlign: 'left' }}>Date</th>
                </tr>
              </thead>
              <tbody>
                {escrow.ledger.map((entry: any) => (
                  <tr key={entry.id}>
                    <td style={{ fontSize: 12, textTransform: 'capitalize' }}>{entry.party}</td>
                    <td style={{ fontSize: 12, textTransform: 'capitalize', color: entry.entry_type === 'credit' ? '#10b981' : '#ef4444' }}>{entry.entry_type}</td>
                    <td style={{ fontSize: 12, fontFamily: "'SF Mono','Cascadia Code',monospace" }}>₦{parseFloat(entry.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                    <td style={{ fontSize: 11, color: '#64748b' }}>{formatDate(entry.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {actionModal && (
        <EscrowActionModal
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
