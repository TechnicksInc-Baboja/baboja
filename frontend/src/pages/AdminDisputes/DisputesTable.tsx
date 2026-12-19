import { useNavigate } from 'react-router-dom'

export interface DisputeRow {
  id: number
  order: number
  order_number: string
  escrow_id: number | null
  amount: string | null
  reason: string
  status: string
  priority: string
  buyer_id: number
  buyer_email: string
  buyer_name: string
  buyer_avatar: string | null
  seller_id: number
  seller_email: string
  seller_name: string
  seller_avatar: string | null
  created_at: string
  updated_at: string
}

interface Props { disputes: DisputeRow[] }

function statusLabel(s: string) {
  const m: Record<string, string> = { open: 'Open', reviewing: 'Reviewing', resolved: 'Resolved', rejected: 'Rejected' }
  return m[s] || s
}

function priorityLabel(s: string) {
  const m: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }
  return m[s] || s
}

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function DisputesTable({ disputes }: Props) {
  const nav = useNavigate()

  if (disputes.length === 0) return <div className="ad-rd-empty">No disputes found.</div>

  return (
    <div className="ad-rd-table-wrap">
      <table className="ad-rd-table">
        <thead>
          <tr>
            <th>Dispute</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Escrow</th>
            <th>Amount</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {disputes.map((d) => (
            <tr key={d.id} onClick={() => nav(`/admin/disputes/${d.id}`)}>
              <td>
                <div style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#64748b' }}>#{d.id}</div>
                <div style={{ fontSize: 11, color: '#475569', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.reason}</div>
              </td>
              <td>
                <div className="ad-rd-user-cell">
                  <div className="ad-rd-user-avatar">
                    {d.buyer_avatar ? <img src={d.buyer_avatar} alt="" /> : (d.buyer_name || '?').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="ad-rd-user-name">{d.buyer_name}</div>
                    <div className="ad-rd-user-email">{d.buyer_email}</div>
                  </div>
                </div>
              </td>
              <td>
                <div className="ad-rd-user-cell">
                  <div className="ad-rd-user-avatar">
                    {d.seller_avatar ? <img src={d.seller_avatar} alt="" /> : (d.seller_name || '?').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="ad-rd-user-name">{d.seller_name}</div>
                    <div className="ad-rd-user-email">{d.seller_email}</div>
                  </div>
                </div>
              </td>
              <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#64748b' }}>
                {d.escrow_id ? `#${d.escrow_id}` : '—'}
              </td>
              <td className="ad-rd-amount">
                {d.amount ? `₦${parseFloat(d.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
              </td>
              <td><span className={`ad-rd-badge ad-rd-priority-${d.priority}`}><span className="ad-rd-dot" />{priorityLabel(d.priority)}</span></td>
              <td><span className={`ad-rd-badge ad-rd-status-${d.status}`}><span className="ad-rd-dot" />{statusLabel(d.status)}</span></td>
              <td style={{ color: '#64748b', fontSize: 12 }}>{fmtDate(d.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
