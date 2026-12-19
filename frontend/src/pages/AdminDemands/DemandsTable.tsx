import { useNavigate } from 'react-router-dom'

export interface DemandRow {
  id: number
  title: string
  budget: string
  quantity: number
  status: string
  moderation_status: string
  buyer_id: number
  buyer_email: string
  buyer_name: string
  buyer_avatar: string | null
  category: number
  category_name: string
  is_public: boolean
  total_views: number
  created_at: string
}

interface DemandsTableProps {
  demands: DemandRow[]
}

function modLabel(s: string) {
  const m: Record<string, string> = {
    pending_review: 'Pending Review', approved: 'Approved', rejected: 'Rejected',
    revision_requested: 'Revision Requested', flagged: 'Flagged', hidden: 'Hidden',
  }
  return m[s] || s
}

function statusLabel(s: string) {
  const m: Record<string, string> = {
    open: 'Open', matched: 'Matched', accepted: 'Accepted',
    completed: 'Completed', cancelled: 'Cancelled',
  }
  return m[s] || s
}

function formatDate(d: string) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function DemandsTable({ demands }: DemandsTableProps) {
  const nav = useNavigate()

  if (demands.length === 0) {
    return <div className="ad-dm-empty">No demands found.</div>
  }

  return (
    <div className="ad-dm-table-wrap">
      <table className="ad-dm-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Buyer</th>
            <th>Category</th>
            <th>Budget</th>
            <th>Qty</th>
            <th>Status</th>
            <th>Moderation</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {demands.map((d) => (
            <tr key={d.id} onClick={() => nav(`/admin/demands/${d.id}`)}>
              <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", fontSize: 12, color: '#94a3b8' }}>#{d.id}</td>
              <td>
                <div className="ad-dm-user-cell">
                  <div className="ad-dm-user-avatar">{d.buyer_name.charAt(0).toUpperCase()}</div>
                  <div>
                    <div className="ad-dm-user-name">{d.buyer_name}</div>
                    <div className="ad-dm-user-email">{d.buyer_email}</div>
                  </div>
                </div>
              </td>
              <td style={{ color: '#94a3b8', fontSize: 12 }}>{d.category_name}</td>
              <td className="ad-dm-budget">₦{parseFloat(d.budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
              <td style={{ fontSize: 12, color: '#94a3b8' }}>{d.quantity}</td>
              <td><span className={`ad-dm-status-demand ad-dm-status-${d.status}`}>{statusLabel(d.status)}</span></td>
              <td>
                <span className={`ad-dm-badge ad-dm-mod-${d.moderation_status}`}>
                  <span className="ad-dm-dot" />{modLabel(d.moderation_status)}
                </span>
              </td>
              <td style={{ color: '#64748b', fontSize: 12 }}>{formatDate(d.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
