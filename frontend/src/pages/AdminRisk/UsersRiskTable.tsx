interface RiskUser {
  user_id: number
  user_email: string
  user_name: string
  user_avatar: string | null
  user_role: string
  user_is_verified: boolean
  user_account_status: string
  user_last_login: string | null
  risk_score: number
  investigation_status: string
  trust_score_value: number | null
  wallet_status: string
  wallet_balance: string | null
  multiple_accounts_detected: boolean
  excessive_disputes: boolean
}

interface Props {
  users: RiskUser[]
  page: number
  totalPages: number
  totalCount: number
  onPageChange: (p: number) => void
  onSelect: (user: RiskUser) => void
}

const INV_LABELS: Record<string, string> = {
  none: 'None', pending: 'Pending', investigating: 'Investigating',
  clear: 'Clear', escalated: 'Escalated',
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const ROLE_LABELS: Record<string, string> = { buyer: 'Buyer', seller: 'Seller', admin: 'Admin', user: 'User' }

export default function UsersRiskTable({ users, page, totalPages, totalCount, onPageChange, onSelect }: Props) {
  return (
    <div className="risk-table-wrap">
      <table className="risk-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Risk Score</th>
            <th>Trust Score</th>
            <th>Status</th>
            <th>Investigation</th>
            <th>Account</th>
            <th>Last Login</th>
          </tr>
        </thead>
        <tbody>
          {users.length === 0 ? (
            <tr><td colSpan={8} className="risk-empty">No risk profiles found.</td></tr>
          ) : users.map((u) => (
            <tr key={u.user_id} onClick={() => onSelect(u)}>
              <td>
                <div className="risk-user-cell">
                  <div className="risk-user-avatar">
                    {u.user_avatar ? <img src={u.user_avatar} alt="" /> : (u.user_name || u.user_email).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="risk-user-name">{u.user_name || u.user_email}</div>
                    <div className="risk-user-email">{u.user_email}</div>
                  </div>
                </div>
              </td>
              <td><span className={`risk-badge risk-inv-${u.user_role === 'admin' ? 'escalated' : u.user_role === 'seller' ? 'pending' : 'none'}`}>{ROLE_LABELS[u.user_role] || u.user_role}</span></td>
              <td className="risk-amount">{u.risk_score}</td>
              <td>{u.trust_score_value != null ? u.trust_score_value : '—'}</td>
              <td>
                <span className={`risk-badge risk-inv-${u.investigation_status}`}>
                  <span className="risk-dot" />{INV_LABELS[u.investigation_status] || u.investigation_status}
                </span>
              </td>
              <td>
                {u.multiple_accounts_detected && <span className="risk-badge risk-inv-escalated" style={{ marginRight: 4 }}>Multi</span>}
                {u.excessive_disputes && <span className="risk-badge risk-inv-investigating">Disputes</span>}
              </td>
              <td>
                <span className={`risk-badge ${u.user_account_status === 'suspended' ? 'risk-inv-escalated' : u.user_account_status === 'banned' ? 'risk-inv-escalated' : 'risk-inv-clear'}`}>
                  <span className="risk-dot" />{u.user_account_status}
                </span>
              </td>
              <td style={{ color: '#64748b', fontSize: 11 }}>{formatDate(u.user_last_login)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {totalPages > 1 && (
        <div className="risk-pagination">
          <button className="risk-page-btn" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
          <span className="risk-page-info">Page {page} of {totalPages} ({totalCount} users)</span>
          <button className="risk-page-btn" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
        </div>
      )}
    </div>
  )
}
