import { useNavigate } from 'react-router-dom'

export interface EscrowRow {
  id: number
  order: number
  order_number: string
  amount: string
  status: string
  buyer_id: number
  buyer_email: string
  buyer_name: string
  seller_id: number
  seller_email: string
  seller_name: string
  last_activity: string
  created_at: string
}

interface EscrowsTableProps {
  escrows: EscrowRow[]
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    pending: 'Pending', verification_pending: 'Verification Pending', verified: 'Verified',
    funded: 'Funded', locked: 'Locked', disputed: 'Disputed', under_review: 'Under Review',
    released: 'Released', refunded: 'Refunded', settled: 'Settled', cancelled: 'Cancelled',
  }
  return map[s] || s
}

function formatDate(d: string) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function EscrowsTable({ escrows }: EscrowsTableProps) {
  const nav = useNavigate()

  if (escrows.length === 0) {
    return <div className="ad-es-empty">No escrows found.</div>
  }

  return (
    <div className="ad-es-table-wrap">
      <table className="ad-es-table">
        <thead>
          <tr>
            <th>Escrow</th>
            <th>Order</th>
            <th>Amount</th>
            <th>Status</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {escrows.map((e) => (
            <tr key={e.id} onClick={() => nav(`/admin/escrows/${e.id}`)}>
              <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", fontSize: 12, color: '#94a3b8' }}>#{e.id}</td>
              <td className="ad-es-order-num">{e.order_number}</td>
              <td className="ad-es-amount">₦{parseFloat(e.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
              <td>
                <span className={`ad-es-status-badge ad-es-status-${e.status}`}>
                  <span className="ad-es-status-dot" />{statusLabel(e.status)}
                </span>
              </td>
              <td>
                <div className="ad-es-user-cell">
                  <div className="ad-es-user-avatar">{e.buyer_name.charAt(0).toUpperCase()}</div>
                  <div>
                    <div className="ad-es-user-name">{e.buyer_name}</div>
                    <div className="ad-es-user-email">{e.buyer_email}</div>
                  </div>
                </div>
              </td>
              <td>
                <div className="ad-es-user-cell">
                  <div className="ad-es-user-avatar" style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>{e.seller_name.charAt(0).toUpperCase()}</div>
                  <div>
                    <div className="ad-es-user-name">{e.seller_name}</div>
                    <div className="ad-es-user-email">{e.seller_email}</div>
                  </div>
                </div>
              </td>
              <td style={{ color: '#64748b', fontSize: 12 }}>{formatDate(e.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
