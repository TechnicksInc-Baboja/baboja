import { useNavigate } from 'react-router-dom'

export interface WalletRow {
  id: number
  user: number
  user_email: string
  user_full_name: string
  user_avatar: string | null
  balance: string
  status: string
  last_activity: string | null
  created_at: string
  updated_at: string
}

function statusLabel(s: string) {
  const map: Record<string, string> = { active: 'Active', locked: 'Locked', frozen: 'Frozen', withdrawals_suspended: 'Suspended' }
  return map[s] ?? s
}

function formatDate(d: string | null) {
  if (!d) return '—'
  const dt = new Date(d)
  const now = new Date()
  const diff = now.getTime() - dt.getTime()
  if (diff < 60_000) return 'Just now'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3600_000)}h ago`
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function WalletsTable({ wallets }: { wallets: WalletRow[] }) {
  const nav = useNavigate()

  if (wallets.length === 0) {
    return (
      <div className="ad-wl-table-wrap">
        <div className="ad-wl-empty">No wallets found matching your criteria.</div>
      </div>
    )
  }

  return (
    <div className="ad-wl-table-wrap">
      <table className="ad-wl-table">
        <thead>
          <tr>
            <th>Wallet ID</th>
            <th>User</th>
            <th>Balance</th>
            <th>Status</th>
            <th>Last Activity</th>
          </tr>
        </thead>
        <tbody>
          {wallets.map((w) => (
            <tr key={w.id} onClick={() => nav(`/admin/wallets/${w.id}`)}>
              <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", fontSize: 12, color: '#64748b' }}>
                #{w.id}
              </td>
              <td>
                <div className="ad-wl-user-cell">
                  <div className="ad-wl-user-avatar">
                    {w.user_avatar ? (
                      <img src={w.user_avatar} alt="" />
                    ) : (
                      (w.user_full_name || w.user_email).charAt(0).toUpperCase()
                    )}
                  </div>
                  <div>
                    <div className="ad-wl-user-name">{w.user_full_name || w.user_email}</div>
                    <div className="ad-wl-user-email">{w.user_email}</div>
                  </div>
                </div>
              </td>
              <td>
                <span className="ad-wl-balance">
                  ₦{parseFloat(w.balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </td>
              <td>
                <span className={`ad-wl-status-badge ad-wl-status-${w.status}`}>
                  <span className="ad-wl-status-dot" />
                  {statusLabel(w.status)}
                </span>
              </td>
              <td className="ad-wl-last-activity">{formatDate(w.last_activity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
