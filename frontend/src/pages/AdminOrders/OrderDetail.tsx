import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  ArrowLeft, Snowflake, XCircle, PauseCircle, PlayCircle,
  AlertTriangle, ExternalLink, RefreshCw,
} from 'lucide-react'
import { adminService } from '../../services/adminService'
import OrderTimeline from './OrderTimeline'
import OrderActionModal from './OrderActionModal'
import './AdminOrders.css'

const STATUS_LABELS: Record<string, string> = {
  pending_payment: 'Pending Payment',
  escrow_funded: 'Escrow Funded',
  processing: 'Processing',
  ready_for_delivery: 'Ready for Delivery',
  shipped: 'Shipped',
  delivered: 'Delivered',
  awaiting_buyer_confirmation: 'Awaiting Confirmation',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  disputed: 'Disputed',
  frozen: 'Frozen',
  paused: 'Paused',
}

const ACTION_BUTTONS = [
  { action: 'freeze', label: 'Freeze', icon: Snowflake, color: '--warning', danger: false, statuses: ['pending_payment', 'escrow_funded', 'processing', 'ready_for_delivery', 'shipped', 'delivered', 'awaiting_buyer_confirmation', 'paused'] },
  { action: 'cancel', label: 'Cancel', icon: XCircle, color: '--danger', danger: true, statuses: ['pending_payment', 'escrow_funded', 'processing', 'ready_for_delivery', 'shipped', 'delivered', 'awaiting_buyer_confirmation', 'paused', 'frozen'] },
  { action: 'pause', label: 'Pause', icon: PauseCircle, color: '--warning', danger: false, statuses: ['escrow_funded', 'processing', 'ready_for_delivery'] },
  { action: 'resume', label: 'Resume', icon: PlayCircle, color: '--success', danger: false, statuses: ['paused', 'frozen'] },
  { action: 'escalate', label: 'Escalate to Dispute', icon: AlertTriangle, color: '--danger', danger: true, statuses: ['pending_payment', 'escrow_funded', 'processing', 'ready_for_delivery', 'shipped', 'delivered', 'awaiting_buyer_confirmation', 'paused', 'frozen'] },
]

function fmtPrice(v: string | null | undefined) {
  if (!v) return '₦0.00'
  return '₦' + parseFloat(v).toLocaleString('en-US', { minimumFractionDigits: 2 })
}

function fmtDate(s: string | null | undefined) {
  if (!s) return '—'
  return new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function Avatar({ src, name }: { src: string | null; name: string }) {
  return src ? <img className="ao-avatar" src={src} alt="" /> : <div className="ao-avatar-fallback">{name.charAt(0).toUpperCase()}</div>
}

export default function AdminOrderDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [order, setOrder] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionModal, setActionModal] = useState<string | null>(null)

  const fetchOrder = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res: any = await adminService.orderDetail(Number(id))
      setOrder(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load order')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchOrder() }, [fetchOrder])

  const handleAction = async (action: string, reason: string) => {
    try {
      await adminService.orderAction(Number(id), action, { reason })
      setActionModal(null)
      fetchOrder()
    } catch (err: unknown) {
      // Rethrow so the modal can show the error and re-enable its button.
      throw new Error(err instanceof Error ? err.message : 'Action failed.')
    }
  }

  const handleContact = (party: string) => {
    const convId = order?.conversation_id
    if (convId) {
      window.open(`/messages`, '_blank')
      // Log contact event
      adminService.orderAction(Number(id), party === 'buyer' ? 'contact-buyer' : 'contact-seller', { reason: `Admin contacted ${party}` }).catch(() => {})
    } else {
      window.open(`/messages`, '_blank')
    }
  }

  if (loading && !order) {
    return (
      <div className="ao-detail-container">
        <div className="ao-skeleton" style={{ width: 200, height: 18, marginBottom: 16 }} />
        <div className="ao-skeleton" style={{ width: '60%', height: 28, marginBottom: 20 }} />
        <div className="ao-skeleton" style={{ width: '100%', height: 400 }} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="ao-detail-container">
        <div className="ao-error-state">
          <div className="ao-error-icon">!</div>
          <p className="ao-error-text">{error}</p>
          <button className="ao-retry-btn" onClick={fetchOrder}><RefreshCw size={14} /> Retry</button>
        </div>
      </div>
    )
  }

  if (!order) return null

  const fin = order.financial_summary || {}
  const statusCls = `ao-status-badge ao-status-${order.status}`

  return (
    <div className="ao-detail-container">
      <Link to="/admin/orders" className="ao-back-link"><ArrowLeft size={14} /> Back to Orders</Link>

      {/* ── Header ── */}
      <div className="ao-detail-header">
        <div className="ao-detail-title">
          <h1>{order.order_number}</h1>
          <span>{fmtPrice(fin.total_amount)}</span>
          <span className={statusCls}>
            <span className="ao-status-dot" />
            {STATUS_LABELS[order.status] || order.status}
          </span>
        </div>
      </div>

      {/* ── Action Bar ── */}
      <div className="ao-action-bar">
        {ACTION_BUTTONS.map(btn => {
          if (!btn.statuses.includes(order.status)) return null
          const Icon = btn.icon
          const colorClass = btn.danger ? 'ao-action-btn--danger' : btn.color === '--success' ? 'ao-action-btn--success' : btn.color === '--warning' ? 'ao-action-btn--warning' : ''
          return (
            <button key={btn.action} className={`ao-action-btn ${colorClass}`} onClick={() => setActionModal(btn.action)}>
              <Icon size={14} /> {btn.label}
            </button>
          )
        })}

        {order.escrow_id && (
          <button className="ao-action-btn" onClick={() => navigate(`/admin/escrows/${order.escrow_id}`)}>
            <ExternalLink size={14} /> View Escrow
          </button>
        )}

        <button className="ao-action-btn" onClick={() => navigate(`/admin/wallets?search=${order.buyer_email}`)}>
          <ExternalLink size={14} /> Wallet Txns
        </button>

        <button className="ao-action-btn ao-action-btn--success" onClick={() => handleContact('buyer')}>
          Contact Buyer
        </button>
        <button className="ao-action-btn ao-action-btn--success" onClick={() => handleContact('seller')}>
          Contact Seller
        </button>
      </div>

      {/* ── Buyer & Seller ── */}
      <div className="ao-detail-grid">
        <div className="ao-card">
          <h3 className="ao-card-title">Buyer Information</h3>
          <div className="ao-user-block">
            <Avatar src={order.buyer_avatar} name={order.buyer_name} />
            <div className="ao-user-info">
              <div className="ao-user-name">{order.buyer_name}</div>
              <div className="ao-user-email">{order.buyer_email}</div>
              <div className="ao-user-meta">Joined {fmtDate(order.buyer_joined)} · {order.buyer_orders_count} orders · Balance: {fmtPrice(order.buyer_wallet_balance)}</div>
            </div>
          </div>
        </div>
        <div className="ao-card">
          <h3 className="ao-card-title">Seller Information</h3>
          <div className="ao-user-block">
            <Avatar src={order.seller_avatar} name={order.seller_name} />
            <div className="ao-user-info">
              <div className="ao-user-name">{order.seller_name}</div>
              <div className="ao-user-email">{order.seller_email}</div>
              <div className="ao-user-meta">
                Joined {fmtDate(order.seller_joined)} · {order.seller_orders_count} orders
                {order.seller_business_name && <> · {order.seller_business_name}</>}
                {order.seller_verification_status && <> · {order.seller_verification_status}</>}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Demand & Offer ── */}
      <div className="ao-detail-grid">
        <div className="ao-card">
          <h3 className="ao-card-title">Demand Details</h3>
          <div className="ao-info-row"><span className="ao-info-label">Title</span><span className="ao-info-value">{order.demand_title}</span></div>
          {order.demand_description && <div className="ao-info-row"><span className="ao-info-label">Description</span><span className="ao-info-value" style={{ maxWidth: '60%', textAlign: 'right' }}>{order.demand_description}</span></div>}
          <div className="ao-info-row"><span className="ao-info-label">Budget</span><span className="ao-info-value">{fmtPrice(order.demand_budget)}</span></div>
          <div className="ao-info-row"><span className="ao-info-label">Status</span><span className="ao-info-value">{order.demand_status}</span></div>
          <div className="ao-info-row"><span className="ao-info-label">Created</span><span className="ao-info-value">{fmtDate(order.demand_created)}</span></div>
        </div>
        <div className="ao-card">
          <h3 className="ao-card-title">Accepted Offer</h3>
          <div className="ao-info-row"><span className="ao-info-label">Price</span><span className="ao-info-value">{fmtPrice(order.offer_price)}</span></div>
          <div className="ao-info-row"><span className="ao-info-label">Delivery Days</span><span className="ao-info-value">{order.offer_delivery_days}</span></div>
          {order.offer_warranty && <div className="ao-info-row"><span className="ao-info-label">Warranty</span><span className="ao-info-value">{order.offer_warranty}</span></div>}
          <div className="ao-info-row"><span className="ao-info-label">Message</span><span className="ao-info-value" style={{ maxWidth: '60%', textAlign: 'right' }}>{order.offer_message}</span></div>
          <div className="ao-info-row"><span className="ao-info-label">Status</span><span className="ao-info-value">{order.offer_status}</span></div>
          <div className="ao-info-row"><span className="ao-info-label">Created</span><span className="ao-info-value">{fmtDate(order.offer_created)}</span></div>
        </div>
      </div>

      {/* ── Financial Summary ── */}
      <div className="ao-card ao-card-full" style={{ marginBottom: 18 }}>
        <h3 className="ao-card-title">Financial Summary</h3>
        <div className="ao-financial-summary">
          <div className="ao-fin-item"><div className="ao-fin-label">Total Amount</div><div className="ao-fin-value">{fmtPrice(fin.total_amount)}</div></div>
          <div className="ao-fin-item"><div className="ao-fin-label">Escrow Amount</div><div className="ao-fin-value">{fmtPrice(fin.escrow_amount)}</div></div>
          <div className="ao-fin-item"><div className="ao-fin-label">Commission</div><div className="ao-fin-value">{fmtPrice(fin.platform_commission)}</div></div>
          <div className="ao-fin-item"><div className="ao-fin-label">Seller Payout</div><div className="ao-fin-value">{fmtPrice(fin.seller_payout)}</div></div>
          <div className="ao-fin-item"><div className="ao-fin-label">Refund</div><div className="ao-fin-value" style={{ color: parseFloat(fin.refund_amount) > 0 ? '#EF4444' : '#111827' }}>{fmtPrice(fin.refund_amount)}</div></div>
        </div>
      </div>

      {/* ── Tracking & Shipping ── */}
      {(order.tracking_number || order.carrier || order.shipping_address) && (
        <div className="ao-card ao-card-full" style={{ marginBottom: 18 }}>
          <h3 className="ao-card-title">Tracking &amp; Shipping</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {order.carrier && <div className="ao-info-row"><span className="ao-info-label">Carrier</span><span className="ao-info-value">{order.carrier}</span></div>}
            {order.tracking_number && <div className="ao-info-row"><span className="ao-info-label">Tracking #</span><span className="ao-info-value">{order.tracking_number}</span></div>}
            {order.shipping_address && <div className="ao-info-row" style={{ gridColumn: '1 / -1' }}><span className="ao-info-label">Shipping Address</span><span className="ao-info-value">{order.shipping_address}</span></div>}
          </div>
        </div>
      )}

      {/* ── Timeline & Transactions ── */}
      <div className="ao-detail-grid">
        <div className="ao-card">
          <h3 className="ao-card-title">Order Timeline</h3>
          <OrderTimeline events={order.timeline} />
        </div>

        <div>
          {/* Escrow Info */}
          <div className="ao-card" style={{ marginBottom: 18 }}>
            <h3 className="ao-card-title">Escrow Details</h3>
            {order.escrow_id ? (
              <>
                <div className="ao-info-row"><span className="ao-info-label">Escrow #</span><span className="ao-info-value">{order.escrow_id}</span></div>
                <div className="ao-info-row"><span className="ao-info-label">Amount</span><span className="ao-info-value">{fmtPrice(order.escrow_amount)}</span></div>
                <div className="ao-info-row"><span className="ao-info-label">Status</span><span className="ao-info-value">{order.escrow_status}</span></div>
                <div className="ao-info-row"><span className="ao-info-label">Funded</span><span className="ao-info-value">{fmtDate(order.escrow_funded_at)}</span></div>
                <div className="ao-info-row"><span className="ao-info-label">Locked</span><span className="ao-info-value">{fmtDate(order.escrow_locked_at)}</span></div>
                <div className="ao-info-row"><span className="ao-info-label">Released</span><span className="ao-info-value">{fmtDate(order.escrow_released_at)}</span></div>
                {order.notes && <div className="ao-info-row"><span className="ao-info-label">Notes</span><span className="ao-info-value">{order.notes}</span></div>}
              </>
            ) : (
              <div style={{ fontSize: 13, color: '#9ca3af', padding: 8 }}>No escrow created yet.</div>
            )}
          </div>

          {/* Wallet Transactions */}
          <div className="ao-card">
            <h3 className="ao-card-title">Wallet Transactions</h3>
            {order.transactions && order.transactions.length > 0 ? (
              <table className="ao-audit-table">
                <thead>
                  <tr><th>Type</th><th>Amount</th><th>Status</th><th>Date</th></tr>
                </thead>
                <tbody>
                  {order.transactions.map((tx: any) => (
                    <tr key={tx.id}>
                      <td style={{ textTransform: 'capitalize' }}>{tx.type?.replace('_', ' ')}</td>
                      <td>{fmtPrice(tx.amount)}</td>
                      <td>{tx.status}</td>
                      <td>{fmtDate(tx.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div style={{ fontSize: 13, color: '#9ca3af', padding: 8 }}>No transactions yet.</div>
            )}
          </div>
        </div>
      </div>

      {/* ── Audit Logs ── */}
      <div className="ao-card ao-card-full" style={{ marginTop: 18 }}>
        <h3 className="ao-card-title">Admin Audit Log</h3>
        {order.audit_logs && order.audit_logs.length > 0 ? (
          <table className="ao-audit-table">
            <thead>
              <tr><th>Staff</th><th>Action</th><th>Description</th><th>Status</th><th>Date</th></tr>
            </thead>
            <tbody>
              {order.audit_logs.map((log: any) => (
                <tr key={log.id}>
                  <td>{log.actor_name || log.actor_email}</td>
                  <td style={{ textTransform: 'capitalize' }}>{log.action?.replace(/_/g, ' ')}</td>
                  <td>{log.description}</td>
                  <td>{log.status}</td>
                  <td>{fmtDate(log.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ fontSize: 13, color: '#9ca3af', padding: 8 }}>No audit logs yet.</div>
        )}
      </div>

      {/* ── Action Modal ── */}
      {actionModal && (
        <OrderActionModal
          title={`${actionModal.charAt(0).toUpperCase() + actionModal.slice(1).replace('_', ' ')} Order`}
          description={`Are you sure you want to ${actionModal} this order? This action will be logged.`}
          actionColor={['cancel', 'escalate'].includes(actionModal) ? '#EF4444' : actionModal === 'resume' ? '#059669' : '#F59E0B'}
          confirmLabel={`Confirm ${actionModal.charAt(0).toUpperCase() + actionModal.slice(1)}`}
          onConfirm={reason => handleAction(actionModal, reason)}
          onClose={() => setActionModal(null)}
        />
      )}
    </div>
  )
}
