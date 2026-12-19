import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, DollarSign, Calendar, User, Package, RefreshCw, CheckCircle, Lock, Clock, ShieldCheck, AlertTriangle, MessageCircle, Truck, Star, ThumbsUp, Ban, Wallet } from 'lucide-react'
import { orderService } from '../../services'
import { useApp } from '../../context/AppContext'
import { useRightPanel } from '../../context/RightPanelContext'
import ReviewForm from '../../components/ReviewForm'
import VerificationWarningModal from '../../components/VerificationWarningModal'
import DisputeForm from '../../components/DisputeForm'
import { getEscrowFundingState } from '../../utils/escrowFunding'

const ORDER_STATUS_STYLES = {
  pending:                     { bg: '#FFFBEB', color: '#D97706', label: 'Pending' },
  pending_payment:             { bg: '#FFFBEB', color: '#D97706', label: 'Pending Payment' },
  escrow_funded:               { bg: '#EFF6FF', color: '#2563EB', label: 'Escrow Funded' },
  processing:                  { bg: '#EFF6FF', color: '#2563EB', label: 'Processing' },
  ready_for_delivery:          { bg: '#F3E8FF', color: '#9333EA', label: 'Ready for Delivery' },
  shipped:                     { bg: '#F0FDF4', color: '#16A34A', label: 'Shipped' },
  delivered:                   { bg: '#F0FDF4', color: '#16A34A', label: 'Delivered' },
  awaiting_buyer_confirmation: { bg: '#FFFBEB', color: '#D97706', label: 'Awaiting Confirmation' },
  released:                    { bg: '#EFF6FF', color: '#2563EB', label: 'Released' },
  completed:                   { bg: '#059669', color: '#fff', label: 'Completed' },
  cancelled:                   { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
  refunded:                    { bg: '#FEF2F2', color: '#DC2626', label: 'Refunded' },
  disputed:                    { bg: '#FEF2F2', color: '#991B1B', label: 'Disputed' },
  frozen:                      { bg: '#E0E7FF', color: '#3730A3', label: 'Frozen' },
  paused:                      { bg: '#F3E8FF', color: '#6B21A8', label: 'Paused' },
}

const ESCROW_STEPS = [
  { key: 'pending',              label: 'Pending',     icon: Clock },
  { key: 'verification_pending', label: 'Verify',      icon: ThumbsUp },
  { key: 'verified',             label: 'Verified',    icon: CheckCircle },
  { key: 'funded',               label: 'Funded',      icon: Lock },
  { key: 'locked',               label: 'Locked',      icon: ShieldCheck },
  { key: 'released',             label: 'Released',    icon: CheckCircle },
  { key: 'settled',              label: 'Settled',     icon: CheckCircle },
]

const ESCROW_OUTCOME_STEPS = {
  disputed:   { key: 'disputed', label: 'Disputed',    icon: AlertTriangle },
  under_review: { key: 'under_review', label: 'Under Review', icon: ShieldCheck },
  cancelled:  { key: 'cancelled', label: 'Cancelled',  icon: Ban },
  refunded:   { key: 'refunded', label: 'Refunded',    icon: AlertTriangle },
}

function getEscrowTimeline(escrow) {
  const status = escrow?.status ?? 'pending'
  const currentStepIdx = ESCROW_STEPS.findIndex((step) => step.key === status)
  if (currentStepIdx !== -1) return { steps: ESCROW_STEPS, currentStepIdx }

  const outcomeStep = ESCROW_OUTCOME_STEPS[status]
  if (!outcomeStep) return { steps: ESCROW_STEPS, currentStepIdx: -1 }

  let lastCompletedStepIdx = 0
  if (escrow?.verification_pending_at) lastCompletedStepIdx = 1
  if (escrow?.buyer_verified_at && escrow?.seller_verified_at) lastCompletedStepIdx = 2
  if (escrow?.funded_at) lastCompletedStepIdx = 3
  if (escrow?.locked_at) lastCompletedStepIdx = 4
  if (escrow?.released_at) lastCompletedStepIdx = 5
  if (escrow?.settled_at) lastCompletedStepIdx = 6

  const steps = [...ESCROW_STEPS.slice(0, lastCompletedStepIdx + 1), outcomeStep]
  return { steps, currentStepIdx: steps.length - 1 }
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function displayPrice(amountStr) {
  if (!amountStr) return '₦0.00'
  const [int, dec = '00'] = amountStr.split('.')
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `₦${withCommas}.${dec}`
}

function getDisplayName(person) {
  if (!person) return '—'
  if (person.first_name) return `${person.first_name} ${person.last_name ?? ''}`.trim()
  return person.email ?? '—'
}

export default function OrderDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { user } = useApp()
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [actionLoading, setActionLoading] = useState(null)
  const [message, setMessage] = useState({ type: null, text: null })
  const [showReviewForm, setShowReviewForm] = useState(false)
  const [showBuyerReviewForm, setShowBuyerReviewForm] = useState(false)
  const [showVerifyModal, setShowVerifyModal] = useState(false)
  const [showDisputeForm, setShowDisputeForm] = useState(false)
  const { setPanelContent } = useRightPanel()

  const showMessage = useCallback((type, text) => {
    setMessage({ type, text })
    setTimeout(() => setMessage({ type: null, text: null }), 4000)
  }, [])

  const fetchOrder = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const data = await orderService.getById(id)
      setOrder(data)
    } catch (err) {
      // Never substitute demo data for a real order id: a fake "pending"
      // order hides the actual escrow state and its Fund button.
      setOrder(null)
      setError(err?.data?.detail ?? err?.message ?? 'Unable to load this order.')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchOrder() }, [fetchOrder])

  const execAction = useCallback(async (actionName, actionFn, updates, walletUpdate) => {
    const PAST_TENSE = {
      verify:  'verified',
      cancel:  'cancelled',
      fund:    'funded',
      lock:    'locked',
      ship:    'shipped',
      deliver: 'delivered',
      release: 'released',
      refund:  'refunded',
    }
    setActionLoading(actionName)
    try {
      const data = await actionFn()
      setOrder((prev) => {
        const next = { ...prev, ...(updates(data) || {}) }
        if (walletUpdate) next.wallet_balance = data.wallet_balance ?? prev.wallet_balance
        return next
      })
      const pastTense = PAST_TENSE[actionName] ?? `${actionName}d`
      showMessage('success', `Order ${pastTense} successfully.`)
    } catch (err) {
      const msg = err?.data?.detail ?? err?.message ?? `Failed to ${actionName}`
      showMessage('error', msg)
    } finally { setActionLoading(null) }
  }, [showMessage])

  const handleVerify = useCallback(() => {
    execAction('verify', () => orderService.verifyEscrow(order.id), (d) => {
      const esc = d.escrow || {}
      return {
        escrow: { ...order.escrow, ...esc },
      }
    }, false)
    setShowVerifyModal(false)
  }, [execAction, order])

  const handleCancel = useCallback(() =>
    execAction('cancel', () => orderService.cancelEscrow(order.id), (d) => ({
      status: d.status ?? 'cancelled',
      escrow: { ...order.escrow, status: d.escrow?.status ?? 'cancelled' },
    }), false), [execAction, order])

  const handleFundEscrow = useCallback(() =>
    execAction('fund', () => orderService.fundEscrow(order.id), (d) => ({
      escrow: { ...order.escrow, ...(d.escrow || {}), status: d.escrow?.status ?? 'funded' },
    }), true), [execAction, order])

  const handleLockEscrow = useCallback(() =>
    execAction('lock', () => orderService.lockEscrow(order.id), (d) => ({
      status: d.status ?? 'processing',
      escrow: { ...order.escrow, ...(d.escrow || {}), status: d.escrow?.status ?? 'locked' },
    }), true), [execAction, order])

  const handleShip = useCallback(() =>
    execAction('ship', () => orderService.ship(order.id), (d) => ({ status: d.status ?? 'shipped' }), false), [execAction, order])

  const handleDeliver = useCallback(() =>
    execAction('deliver', () => orderService.deliver(order.id), (d) => ({ status: d.status ?? 'delivered' }), false), [execAction, order])

  const handleReleaseEscrow = useCallback(() =>
    execAction('release', () => orderService.releaseEscrow(order.id), (d) => ({
      status: d.status ?? 'released',
      escrow: { ...order.escrow, ...(d.escrow || {}), status: d.escrow?.status ?? 'released' },
    }), true), [execAction, order])

  const handleSellerConfirmRelease = useCallback(() =>
    execAction('confirm', () => orderService.sellerConfirmRelease(order.id), (d) => ({
      status: d.status ?? 'completed',
      escrow: { ...order.escrow, ...(d.escrow || {}), status: d.escrow?.status ?? 'settled' },
    }), true), [execAction, order])

  const handleRefundEscrow = useCallback(() =>
    execAction('refund', () => orderService.refundEscrow(order.id), (d) => ({
      status: d.status ?? 'cancelled',
      escrow: { ...order.escrow, ...(d.escrow || {}), status: d.escrow?.status ?? 'refunded' },
    }), true), [execAction, order])

  const handleDisputeSuccess = () => {
    setShowDisputeForm(false)
    setOrder((prev) => ({
      ...prev,
      escrow: { ...prev.escrow, status: 'disputed' },
    }))
    showMessage('success', 'Dispute opened successfully.')
  }

  useEffect(() => {
    if (!order || loading) return
    const escrow = order.escrow ?? {}
    const escrowStatus = escrow.status ?? 'pending'
    const { steps: timelineSteps, currentStepIdx } = getEscrowTimeline(escrow)
    const userEmail = user?.email ?? ''
    const isBuyer = order.buyer?.email === userEmail || order.buyer?.id === user?.id
    const isSeller = order.seller?.email === userEmail || order.seller?.id === user?.id
    const amount = order.amount ?? order.escrow?.amount ?? null
    const buyerVerified = !!order.escrow?.buyer_verified_at
    const sellerVerified = !!order.escrow?.seller_verified_at
    const canOpenDispute =
      !['completed', 'cancelled', 'refunded', 'disputed'].includes(order.status) &&
      ['verification_pending', 'funded', 'locked'].includes(escrowStatus)
    const { canFund: canFundEscrow, shortfall } = getEscrowFundingState(order.wallet_balance, amount)
    setPanelContent(
      <div className="esc-card">
        <h3 className="br-side-title">Escrow Status</h3>

        {message.type && (
          <div className={`br-alert br-alert--${message.type}`} style={{ marginBottom: 10 }}>
            <span>{message.text}</span>
          </div>
        )}
        <div className="esc-timeline">
          {timelineSteps.map((step, idx) => {
            const Icon = step.icon
            const isDone = idx <= currentStepIdx
            const isCurrent = idx === currentStepIdx
            return (
              <div key={step.key} className={`esc-step${isDone ? ' esc-step--done' : ''}${isCurrent ? ' esc-step--current' : ''}`}>
                <div className="esc-step-icon">
                  <Icon size={14} strokeWidth={2} />
                </div>
                <div className="esc-step-info">
                  <span className="esc-step-label">{step.label}</span>
                  {isCurrent && escrowStatus !== 'released' && escrowStatus !== 'refunded' && escrowStatus !== 'settled' && escrowStatus !== 'cancelled' && (
                    <span className="esc-step-active">Active</span>
                  )}
                </div>
                {idx < timelineSteps.length - 1 && <div className={`esc-step-line${isDone ? ' esc-step-line--done' : ''}`} />}
              </div>
            )
          })}
        </div>

        {escrowStatus === 'refunded' && (
          <div className="esc-refunded-note">
            <AlertTriangle size={13} /> This order was refunded.
          </div>
        )}
        {escrowStatus === 'cancelled' && (
          <div className="esc-refunded-note">
            <Ban size={13} /> This order was cancelled.
          </div>
        )}
        {escrowStatus === 'disputed' && (
          <div className="esc-refunded-note">
            <AlertTriangle size={13} /> A dispute has been opened for this order.
          </div>
        )}
        {escrowStatus === 'under_review' && (
          <div className="esc-refunded-note">
            <ShieldCheck size={13} /> This dispute is under admin review.
          </div>
        )}
        {escrowStatus === 'settled' && (
          <div className="esc-refunded-note">
            <CheckCircle size={13} /> Funds were split. Buyer: {displayPrice(order.escrow?.settled_amount_buyer)} | Seller: {displayPrice(order.escrow?.settled_amount_seller)}
          </div>
        )}

        {order.status === 'pending_payment' && escrowStatus === 'verification_pending' && !buyerVerified && isBuyer && (
          <button className="esc-btn esc-btn--verify" onClick={() => setShowVerifyModal(true)} disabled={actionLoading === 'verify'}>
            <ThumbsUp size={14} /> Verify Transaction
          </button>
        )}
        {order.status === 'pending_payment' && escrowStatus === 'verification_pending' && !sellerVerified && isSeller && (
          <button className="esc-btn esc-btn--verify" onClick={handleVerify} disabled={actionLoading === 'verify'}>
            {actionLoading === 'verify' ? 'Processing…' : <><ThumbsUp size={14} /> Verify Transaction</>}
          </button>
        )}
        {order.status === 'pending_payment' && escrowStatus === 'verification_pending' && buyerVerified && isBuyer && (
          <p className="esc-waiting">You have verified. Waiting for seller to verify…</p>
        )}
        {order.status === 'pending_payment' && escrowStatus === 'verification_pending' && sellerVerified && isSeller && (
          <p className="esc-waiting">You have verified. Waiting for buyer to verify…</p>
        )}

        {order.status === 'pending_payment' && ['pending', 'verification_pending'].includes(escrowStatus) && !buyerVerified && isBuyer && (
          <button className="esc-btn esc-btn--refund" onClick={handleCancel} disabled={actionLoading === 'cancel'}>
            {actionLoading === 'cancel' ? 'Processing…' : <><Ban size={14} /> Cancel Order</>}
          </button>
        )}

        {escrowStatus === 'verified' && isBuyer && order.status === 'pending_payment' && (
          canFundEscrow ? (
            <button className="esc-btn esc-btn--fund" onClick={handleFundEscrow} disabled={actionLoading === 'fund'}>
              {actionLoading === 'fund' ? 'Processing…' : <><Lock size={14} /> Fund Escrow ({displayPrice(amount)})</>}
            </button>
          ) : (
            <div className="esc-insufficient">
              <div className="esc-insufficient-text">
                <AlertTriangle size={14} />
                <div>
                  <strong>Insufficient wallet balance</strong>
                  <p>You need {displayPrice(shortfall.toFixed(2))} more to fund this escrow.</p>
                </div>
              </div>
              <button className="esc-btn esc-btn--fund" onClick={() => nav('/wallet')}>
                <Wallet size={14} /> Fund Wallet
              </button>
            </div>
          )
        )}

        {escrowStatus === 'funded' && isSeller && ['pending_payment', 'escrow_funded'].includes(order.status) && (
          <button className="esc-btn esc-btn--lock" onClick={handleLockEscrow} disabled={actionLoading === 'lock'}>
            {actionLoading === 'lock' ? 'Processing…' : <><ShieldCheck size={14} /> Lock Escrow & Start Processing</>}
          </button>
        )}

        {isSeller && order.status === 'processing' && escrowStatus === 'locked' && (
          <button className="esc-btn esc-btn--ship" onClick={handleShip} disabled={actionLoading === 'ship'}>
            {actionLoading === 'ship' ? 'Processing…' : <><Truck size={14} /> Mark as Shipped</>}
          </button>
        )}

        {isBuyer && order.status === 'shipped' && escrowStatus === 'locked' && (
          <button className="esc-btn esc-btn--receive" onClick={handleDeliver} disabled={actionLoading === 'deliver'}>
            {actionLoading === 'deliver' ? 'Processing…' : <><Package size={14} /> Mark as Delivered</>}
          </button>
        )}

        {isBuyer && escrowStatus === 'locked' && order.status === 'delivered' && (
          <button className="esc-btn esc-btn--release" onClick={handleReleaseEscrow} disabled={actionLoading === 'release'}>
            {actionLoading === 'release' ? 'Processing…' : <><CheckCircle size={14} /> Release Escrow</>}
          </button>
        )}

        {isSeller && escrowStatus === 'released' && order.status === 'released' && (
          <button className="esc-btn esc-btn--release" onClick={handleSellerConfirmRelease} disabled={actionLoading === 'confirm'}>
            {actionLoading === 'confirm' ? 'Processing…' : <><CheckCircle size={14} /> Confirm Receipt of Payment</>}
          </button>
        )}

        {isBuyer && buyerVerified && canOpenDispute && (
          <button className="esc-btn esc-btn--dispute" onClick={() => setShowDisputeForm(true)}>
            <AlertTriangle size={14} /> Open Dispute
          </button>
        )}

        {isSeller && canOpenDispute && (escrowStatus === 'funded' || escrowStatus === 'locked') && (
          <button className="esc-btn esc-btn--dispute" onClick={() => setShowDisputeForm(true)}>
            <AlertTriangle size={14} /> Open Dispute
          </button>
        )}

        {isBuyer && order.status === 'escrow_funded' && escrowStatus === 'funded' && (
          <button className="esc-btn esc-btn--refund" onClick={handleRefundEscrow} disabled={actionLoading === 'refund'}>
            {actionLoading === 'refund' ? 'Processing…' : <><AlertTriangle size={14} /> Cancel & Refund Escrow</>}
          </button>
        )}

        {escrowStatus === 'released' && (
          <div className="esc-complete-badge">
            <CheckCircle size={14} /> Payment Released — Awaiting Seller Confirmation
          </div>
        )}

        {escrowStatus === 'settled' && (
          <div className="esc-complete-badge">
            <CheckCircle size={14} /> Order Completed — Seller Confirmed Receipt
          </div>
        )}

        {isBuyer && order.status === 'completed' && escrowStatus === 'settled' && !order.has_review ? (
          <button className="esc-btn esc-btn--review" onClick={() => setShowReviewForm(true)}>
            <Star size={14} /> Write a Review
          </button>
        ) : null}

        {isSeller && order.status === 'completed' && escrowStatus === 'settled' && !order.has_buyer_review ? (
          <button className="esc-btn esc-btn--review" onClick={() => setShowBuyerReviewForm(true)}>
            <Star size={14} /> Review Buyer
          </button>
        ) : null}

        {((isBuyer && order.has_review) || (isSeller && order.has_buyer_review)) ? (
          <div className="esc-complete-badge">
            <CheckCircle size={14} /> Review submitted
          </div>
        ) : null}

        {showReviewForm && (
          <ReviewForm
            orderId={order.id}
            targetEmail={order.seller?.email}
            targetType="seller"
            onClose={() => setShowReviewForm(false)}
            onSubmit={() => { setShowReviewForm(false); fetchOrder() }}
          />
        )}

        {showBuyerReviewForm && (
          <ReviewForm
            orderId={order.id}
            targetEmail={order.buyer?.email}
            targetType="buyer"
            onClose={() => setShowBuyerReviewForm(false)}
            onSubmit={() => { setShowBuyerReviewForm(false); fetchOrder() }}
          />
        )}

        {order.status !== 'cancelled' && order.status !== 'completed' && (
          <button className="esc-btn esc-btn--message" onClick={() => nav('/messages', { state: { orderId: order.id } })}>
            <MessageCircle size={14} /> Message {isBuyer ? 'Seller' : 'Buyer'}
          </button>
        )}
      </div>,
      '', 'Escrow Status'
    )
    return () => setPanelContent(null)
  }, [order, loading, user, actionLoading, message, showReviewForm, showBuyerReviewForm, setPanelContent, nav, fetchOrder,
    handleVerify, handleCancel, handleFundEscrow, handleLockEscrow, handleShip, handleDeliver,
    handleReleaseEscrow, handleSellerConfirmRelease, handleRefundEscrow])

  if (loading) {
    return (
      <div className="page-left">
        <div className="br-loading"><div className="br-spinner" /><span>Loading order…</span></div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page-left">
        <div className="br-error">
          <p>{error}</p>
          <button className="br-retry-btn" onClick={fetchOrder}><RefreshCw size={14} /> Retry</button>
        </div>
      </div>
    )
  }

  if (!order) {
    return (
      <div className="page-left">
        <div className="br-empty"><h3>Order not found</h3></div>
      </div>
    )
  }

  const orderStyle = ORDER_STATUS_STYLES[order.status] ?? ORDER_STATUS_STYLES.pending
  const amount = order.amount ?? order.escrow?.amount ?? null
  const title = order.buyer_request_title
    || order.buyer_request?.title
    || order.title
    || `Order #${order.order_number ?? order.id}`

  const buyerVerified = !!order.escrow?.buyer_verified_at
  const sellerVerified = !!order.escrow?.seller_verified_at

  return (
    <>
      <div className="page-left">
        <div className="od-detail">
          <button className="br-back-btn" onClick={() => nav('/orders')}>
            <ArrowLeft size={16} /> Back to orders
          </button>

          {message.type && (
            <div className={`br-alert br-alert--${message.type}`} style={{ marginBottom: 12 }}>
              <span>{message.text}</span>
              <button className="br-alert-close" onClick={() => setMessage({ type: null, text: null })}>x</button>
            </div>
          )}

          <div className="od-detail-header">
            <div className="od-detail-badges">
              <span className="br-badge" style={{ background: orderStyle.bg, color: orderStyle.color }}>
                {orderStyle.label}
              </span>
            </div>
            <h1 className="od-detail-title">{title}</h1>
            <p className="od-detail-id">Order #{order.order_number ?? order.id}</p>
          </div>

          <div className="wlt-bar">
            <div className="wlt-bar-label">
              <DollarSign size={15} strokeWidth={1.8} />
              Wallet Balance
            </div>
            <div className="wlt-bar-amount">
              {displayPrice(order.wallet_balance ?? '0.00')}
            </div>
          </div>

          <div className="od-section">
            <h3 className="od-section-title">Order Details</h3>
            <div className="od-info-grid">
              {amount && (
                <div className="od-info-item">
                  <DollarSign size={14} strokeWidth={1.8} />
                  <div>
                    <span className="od-info-label">Total Amount</span>
                    <span className="od-info-value">{displayPrice(amount)}</span>
                  </div>
                </div>
              )}
              {order.delivery_days && (
                <div className="od-info-item">
                  <Package size={14} strokeWidth={1.8} />
                  <div>
                    <span className="od-info-label">Delivery</span>
                    <span className="od-info-value">{order.delivery_days} days</span>
                  </div>
                </div>
              )}
              <div className="od-info-item">
                <Calendar size={14} strokeWidth={1.8} />
                <div>
                  <span className="od-info-label">Created</span>
                  <span className="od-info-value">{formatDate(order.created_at)}</span>
                </div>
              </div>
              {order.updated_at && order.updated_at !== order.created_at && (
                <div className="od-info-item">
                  <RefreshCw size={14} strokeWidth={1.8} />
                  <div>
                    <span className="od-info-label">Updated</span>
                    <span className="od-info-value">{formatDate(order.updated_at)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="od-section">
            <h3 className="od-section-title">Parties</h3>
            <div className="od-parties">
              <div className="od-party">
                <div className="od-party-avatar" style={{ background: '#FFF0EB', color: '#FF6B35' }}>
                  <User size={16} />
                </div>
                <div>
                  <span className="od-party-label">Buyer</span>
                  <span className="od-party-name">{getDisplayName(order.buyer)}</span>
                  <span className="od-party-email">{order.buyer?.email ?? ''}</span>
                  {buyerVerified && <span className="od-party-badge"><CheckCircle size={12} /> Verified</span>}
                  <a href={`/buyers/${order.buyer?.id}/profile`} className="od-party-link"
                     onClick={(e) => { e.preventDefault(); nav(`/buyers/${order.buyer?.id}/profile`) }}>
                    View Profile
                  </a>
                </div>
              </div>
              <div className="od-party">
                <div className="od-party-avatar" style={{ background: '#EFF6FF', color: '#2563EB' }}>
                  <User size={16} />
                </div>
                <div>
                  <span className="od-party-label">Seller</span>
                  <span className="od-party-name">{getDisplayName(order.seller)}</span>
                  <span className="od-party-email">{order.seller?.email ?? ''}</span>
                  {sellerVerified && <span className="od-party-badge"><CheckCircle size={12} /> Verified</span>}
                  <a href={`/sellers/${order.seller?.id}/profile`} className="od-party-link"
                     onClick={(e) => { e.preventDefault(); nav(`/sellers/${order.seller?.id}/profile`) }}>
                    View Profile
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showVerifyModal && createPortal(
        <VerificationWarningModal
          amount={displayPrice(amount)}
          sellerName={getDisplayName(order.seller)}
          title={title}
          onConfirm={handleVerify}
          onCancel={() => setShowVerifyModal(false)}
          loading={actionLoading === 'verify'}
        />,
        document.body
      )}

      {showDisputeForm && createPortal(
        <DisputeForm
          orderId={order.id}
          onClose={() => setShowDisputeForm(false)}
          onSuccess={handleDisputeSuccess}
        />,
        document.body
      )}
    </>
  )
}