import { useNavigate } from 'react-router-dom'

export interface OfferRow {
  id: number
  offered_price: string
  delivery_days: number
  status: string
  moderation_status: string
  seller_id: number
  seller_email: string
  seller_name: string
  seller_avatar: string | null
  buyer_request_id: number | null
  buyer_request_title: string | null
  created_at: string
  updated_at: string
}

interface Props { offers: OfferRow[] }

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

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function OffersTable({ offers }: Props) {
  const nav = useNavigate()

  if (offers.length === 0) return <div className="ad-of-empty">No offers found.</div>

  return (
    <div className="ad-of-table-wrap">
      <table className="ad-of-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Seller</th>
            <th>Demand</th>
            <th>Amount</th>
            <th>Delivery</th>
            <th>Status</th>
            <th>Moderation</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => (
            <tr key={o.id} onClick={() => nav(`/admin/offers/${o.id}`)}>
              <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#64748b' }}>#{o.id}</td>
              <td>
                <div className="ad-of-user-cell">
                  <div className="ad-of-user-avatar">
                    {o.seller_avatar ? <img src={o.seller_avatar} alt="" /> : o.seller_name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="ad-of-user-name">{o.seller_name}</div>
                    <div className="ad-of-user-email">{o.seller_email}</div>
                  </div>
                </div>
              </td>
              <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#94a3b8' }}>
                {o.buyer_request_title || '—'}
              </td>
              <td className="ad-of-amount">₦{parseFloat(o.offered_price).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
              <td style={{ color: '#94a3b8' }}>{o.delivery_days}d</td>
              <td><span className={`ad-of-status-offer ad-of-status-${o.status}`}>{statusLabel(o.status)}</span></td>
              <td><span className={`ad-of-badge ad-of-mod-${o.moderation_status}`}><span className="ad-of-dot" />{modLabel(o.moderation_status)}</span></td>
              <td style={{ color: '#64748b', fontSize: 12 }}>{fmtDate(o.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
