import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Inbox, ArrowRight, RefreshCw } from 'lucide-react'
import { orderService } from '../../services'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'
import { useRightPanel } from '../../context/RightPanelContext'

const DEMO_ORDERS = [
  { id: 1, title: 'Ergonomic office chair – mesh back', amount: '375.00', status: 'pending', escrow_status: 'verification_pending', buyer: 'Sarah J.', seller: 'TechSupplyCo', delivery_days: 10, created_at: '2026-06-22T10:00:00Z' },
  { id: 2, title: 'MacBook Pro M2 – 16GB RAM', amount: '1750.00', status: 'processing', escrow_status: 'funded', buyer: 'Mike R.', seller: 'GadgetWorld', delivery_days: 5, created_at: '2026-06-21T14:30:00Z' },
  { id: 3, title: 'Custom print order – Mizco Printing', amount: '980.00', status: 'delivered', escrow_status: 'released', buyer: 'Lisa M.', seller: 'PrintPro', delivery_days: 14, created_at: '2026-06-18T09:00:00Z' },
]

const ORDER_STATUS_STYLES = {
  pending:                     { bg: '#FFFBEB', color: '#D97706', label: 'Pending' },
  pending_payment:             { bg: '#FFFBEB', color: '#D97706', label: 'Pending Payment' },
  escrow_funded:               { bg: '#EFF6FF', color: '#2563EB', label: 'Escrow Funded' },
  processing:                  { bg: '#EFF6FF', color: '#2563EB', label: 'Processing' },
  ready_for_delivery:          { bg: '#F3E8FF', color: '#9333EA', label: 'Ready for Delivery' },
  shipped:                     { bg: '#F0FDF4', color: '#16A34A', label: 'Shipped' },
  delivered:                   { bg: '#F0FDF4', color: '#16A34A', label: 'Delivered' },
  awaiting_buyer_confirmation: { bg: '#FFFBEB', color: '#D97706', label: 'Awaiting Confirmation' },
  completed:                   { bg: '#059669', color: '#fff', label: 'Completed' },
  cancelled:                   { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
  refunded:                    { bg: '#FEF2F2', color: '#DC2626', label: 'Refunded' },
  disputed:                    { bg: '#FEF2F2', color: '#991B1B', label: 'Disputed' },
  frozen:                      { bg: '#E0E7FF', color: '#3730A3', label: 'Frozen' },
  paused:                      { bg: '#F3E8FF', color: '#6B21A8', label: 'Paused' },
}

const ESCROW_STATUS_STYLES = {
  pending:              { bg: '#F1F5F9', color: '#64748B', label: 'Pending' },
  verification_pending: { bg: '#FFFBEB', color: '#D97706', label: 'Awaiting Verification' },
  verified:             { bg: '#EFF6FF', color: '#2563EB', label: 'Verified' },
  funded:               { bg: '#EFF6FF', color: '#2563EB', label: 'Escrow Funded' },
  locked:               { bg: '#FFFBEB', color: '#D97706', label: 'Escrow Locked' },
  released:             { bg: '#F0FDF4', color: '#16A34A', label: 'Escrow Released' },
  refunded:             { bg: '#FEF2F2', color: '#DC2626', label: 'Escrow Refunded' },
  disputed:             { bg: '#FEF2F2', color: '#DC2626', label: 'Disputed' },
  under_review:         { bg: '#FFFBEB', color: '#D97706', label: 'Under Review' },
  settled:              { bg: '#F0FDF4', color: '#16A34A', label: 'Settled' },
  cancelled:            { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function displayPrice(amountStr) {
  if (!amountStr) return '₦0.00'
  const [int, dec = '00'] = amountStr.split('.')
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `₦${withCommas}.${dec}`
}

const ORDER_FLOW_CONTENT = (
  <div className="br-side-card">
    <h3 className="br-side-title">Order Flow</h3>
    <p className="br-side-text">
      After an offer is accepted, an order is created. The buyer funds escrow
      to lock in the payment. Once delivery is confirmed, escrow is released
      to the seller.
    </p>
  </div>
)

export default function OrdersPage() {
  const nav = useNavigate()
  const { setPanelContent } = useRightPanel()

  useEffect(() => {
    setPanelContent(ORDER_FLOW_CONTENT, 'page-right--panels', 'Order Flow')
    return () => setPanelContent(null)
  }, [setPanelContent])
  const [orders, setOrders] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isDemo, setIsDemo] = useState(false)

  const fetchOrders = useCallback(async (page = 1) => {
    setLoading(true); setError(null); setIsDemo(false)
    try {
      const res = await orderService.list({ page, page_size: PAGE_SIZE })
      const items = Array.isArray(res) ? res : (res.results ?? [])
      setOrders(items)
      if (!Array.isArray(res)) {
        setTotalCount(res.count ?? items.length)
        setTotalPages(Math.ceil((res.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalCount(items.length)
        setTotalPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      console.warn('Orders API unavailable, using demo:', err.message)
      setIsDemo(true)
      const total = DEMO_ORDERS.length
      setTotalCount(total)
      setTotalPages(Math.ceil(total / PAGE_SIZE))
      const start = (page - 1) * PAGE_SIZE
      setOrders(DEMO_ORDERS.slice(start, start + PAGE_SIZE))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchOrders(currentPage) }, [currentPage, fetchOrders])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function getOrderTitle(order) {
    if (order.buyer_request_title) return order.buyer_request_title
    if (order.buyer_request?.title) return order.buyer_request.title
    if (order.title) return order.title
    return `Order #${order.order_number ?? order.id}`
  }

  function getOrderAmount(order) {
    if (order.amount) return order.amount
    if (order.escrow?.amount) return order.escrow.amount
    if (order.offer?.offered_price) return order.offer.offered_price
    return null
  }

  function getBuyerName(order) {
    if (typeof order.buyer === 'string') return order.buyer
    if (order.buyer?.first_name) return `${order.buyer.first_name} ${order.buyer.last_name ?? ''}`.trim()
    return order.buyer?.email ?? 'Buyer'
  }

  function getSellerName(order) {
    if (typeof order.seller === 'string') return order.seller
    if (order.seller?.first_name) return `${order.seller.first_name} ${order.seller.last_name ?? ''}`.trim()
    return order.seller?.email ?? 'Seller'
  }

  return (
    <>
      <div className="page-left">
        <div className="od-page">
          <div className="br-page-header">
            <div>
              <h2 className="br-page-title">Orders</h2>
              <p className="br-page-subtitle">Track orders and manage escrow payments.</p>
            </div>
          </div>

          {loading ? (
            <div className="br-loading" style={{ padding: 40 }}><div className="br-spinner" /><span>Loading orders…</span></div>
          ) : error ? (
            <div className="br-error" style={{ padding: 40 }}>
              <p>{error}</p>
              <button className="br-retry-btn" onClick={() => fetchOrders(currentPage)}><RefreshCw size={14} /> Retry</button>
            </div>
          ) : !orders || orders.length === 0 ? (
            <div className="br-empty">
              <div className="br-empty-icon"><Inbox size={32} strokeWidth={1.5} /></div>
              <h3>No orders yet</h3>
              <p>Once you accept an offer, the order will appear here.</p>
            </div>
          ) : (
            <>
              {isDemo && (
                <div className="br-notice" style={{ margin: '0 0 12px' }}>
                  Showing sample data — backend API is not available.
                </div>
              )}
              <div className="od-list">
                {orders.map((order) => {
                const orderStyle = ORDER_STATUS_STYLES[order.status] ?? ORDER_STATUS_STYLES.pending
                const escrowStyle = ESCROW_STATUS_STYLES[order.escrow?.status ?? order.escrow_status] ?? ESCROW_STATUS_STYLES.pending
                const amount = getOrderAmount(order)
                return (
                  <div key={order.id} className="od-card" onClick={() => nav(`/orders/${order.id}`)}>
                    <div className="od-card-top">
                      <h3 className="od-card-title">{getOrderTitle(order)}</h3>
                      <span className="br-badge" style={{ background: orderStyle.bg, color: orderStyle.color }}>
                        {orderStyle.label}
                      </span>
                    </div>
                    {amount && (
                      <div className="od-card-amount">
                        {displayPrice(amount)}
                      </div>
                    )}
                    <div className="od-card-meta">
                      <span>{getBuyerName(order)} → {getSellerName(order)}</span>
                      <span><Calendar size={11} />{formatDate(order.created_at)}</span>
                      <span className="br-badge" style={{ background: escrowStyle.bg, color: escrowStyle.color, fontSize: 10, padding: '1px 6px' }}>
                        {escrowStyle.label}
                      </span>
                      <span className="od-view-link">View Details <ArrowRight size={12} /></span>
                    </div>
                  </div>
                )
              })}
              </div>
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalCount={totalCount}
                pageSize={PAGE_SIZE}
                loading={loading}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </div>
      </div>
    </>
  )
}
