import { Link } from 'react-router-dom'

interface OrderRow {
  id: number
  order_number: string
  status: string
  buyer_email: string
  buyer_name: string
  seller_email: string
  seller_name: string
  demand_title: string
  offer_price: string
  total_amount: string | null
  escrow_status: string | null
  payment_status: string | null
  created_at: string
}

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

function StatusBadge({ status }: { status: string }) {
  const cls = `ao-status-badge ao-status-${status}`
  return (
    <span className={cls}>
      <span className="ao-status-dot" />
      {STATUS_LABELS[status] || status}
    </span>
  )
}

function fmtDate(s: string) {
  const d = new Date(s)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtPrice(v: string | null) {
  if (!v) return '—'
  return '₦' + parseFloat(v).toLocaleString('en-US', { minimumFractionDigits: 2 })
}

interface OrdersTableProps {
  orders: OrderRow[]
  page: number
  totalPages: number
  onPageChange: (p: number) => void
}

export default function OrdersTable({ orders, page, totalPages, onPageChange }: OrdersTableProps) {
  if (orders.length === 0) {
    return <div className="ao-empty-state">No orders found.</div>
  }

  return (
    <div className="ao-table-wrap">
      <table className="ao-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Demand</th>
            <th>Value</th>
            <th>Escrow</th>
            <th>Payment</th>
            <th>Status</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {orders.map(o => (
            <tr key={o.id}>
              <td>
                <Link to={`/admin/orders/${o.id}`} className="ao-link">{o.order_number}</Link>
              </td>
              <td>{o.buyer_name}</td>
              <td>{o.seller_name}</td>
              <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.demand_title}</td>
              <td>{fmtPrice(o.offer_price)}</td>
              <td><StatusBadge status={o.escrow_status || '—'} /></td>
              <td style={{ textTransform: 'capitalize' }}>{o.payment_status || '—'}</td>
              <td><StatusBadge status={o.status} /></td>
              <td>{fmtDate(o.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {totalPages > 1 && (
        <div className="ao-pagination">
          <button className="ao-page-btn" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
            <button key={p} className={`ao-page-btn${p === page ? ' ao-page-btn--active' : ''}`} onClick={() => onPageChange(p)}>{p}</button>
          ))}
          <button className="ao-page-btn" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
        </div>
      )}
    </div>
  )
}
