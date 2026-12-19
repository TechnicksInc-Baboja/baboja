import { Eye, AlertTriangle, UserX, RotateCcw, CheckCircle } from 'lucide-react'

interface UserRow {
  id: number
  email: string
  full_name: string
  first_name: string
  last_name: string
  role: string
  is_staff: boolean
  account_status: string
  verification_status: string | null
  wallet_balance: string
  date_joined: string
  last_login: string | null
}

export default function UsersTable({
  users,
  selected,
  onToggleSelect,
  onSelectAll,
  onView,
  onVerify,
  onSuspend,
  onBan,
  onReactivate,
  loading,
}: {
  users: UserRow[]
  selected: Set<number>
  onToggleSelect: (id: number) => void
  onSelectAll: (ids: number[]) => void
  onView: (user: UserRow) => void
  onVerify: (id: number) => void
  onSuspend: (id: number) => void
  onBan: (id: number) => void
  onReactivate: (id: number) => void
  loading: boolean
}) {
  const allSelected = users.length > 0 && users.every((u) => selected.has(u.id))

  const roleBadge = (role: string, isStaff: boolean) => {
    if (isStaff) return <span className="ad-um-badge ad-um-badge--staff">Staff</span>
    if (role === 'seller') return <span className="ad-um-badge ad-um-badge--seller">Seller</span>
    return <span className="ad-um-badge ad-um-badge--buyer">Buyer</span>
  }

  const statusDot = (status: string) => {
    const cls =
      status === 'active' ? 'ad-um-status--active' :
      status === 'suspended' ? 'ad-um-status--suspended' :
      'ad-um-status--banned'
    return <span className={`ad-um-status-dot ${cls}`}>{status}</span>
  }

  const fmtDate = (d: string | null) => {
    if (!d) return '—'
    return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  const fmtWallet = (b: string) => {
    const n = parseFloat(b)
    return '₦' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
  }

  if (!loading && users.length === 0) {
    return (
      <div className="ad-um-table-wrap">
        <div className="ad-um-table-card">
          <div className="ad-um-empty">No users match the current filters.</div>
        </div>
      </div>
    )
  }

  return (
    <div className="ad-um-table-wrap">
      <div className="ad-um-table-card">
        <table className="ad-um-table">
          <thead>
            <tr>
              <th style={{ width: 40 }}>
                <input
                  type="checkbox"
                  className="ad-um-checkbox"
                  checked={allSelected}
                  onChange={() => onSelectAll(users.map((u) => u.id))}
                />
              </th>
              <th>User</th>
              <th>Role</th>
              <th>Verification</th>
              <th>Status</th>
              <th>Wallet</th>
              <th>Joined</th>
              <th>Last Login</th>
              <th style={{ width: 140 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>
                  <input
                    type="checkbox"
                    className="ad-um-checkbox"
                    checked={selected.has(user.id)}
                    onChange={() => onToggleSelect(user.id)}
                  />
                </td>
                <td>
                  <div className="ad-um-user-cell">
                    <span className="ad-um-user-name">{user.full_name || user.email}</span>
                    {user.full_name && <span className="ad-um-user-email">{user.email}</span>}
                  </div>
                </td>
                <td>{roleBadge(user.role, user.is_staff)}</td>
                <td>
                  {user.verification_status ? (
                    <span className="ad-um-badge" style={{
                      background: user.verification_status === 'verified' ? '#ecfdf5' :
                                  user.verification_status === 'rejected' ? '#fef2f2' : '#fffbeb',
                      color: user.verification_status === 'verified' ? '#059669' :
                             user.verification_status === 'rejected' ? '#dc2626' : '#d97706',
                    }}>
                      {user.verification_status}
                    </span>
                  ) : (
                    <span style={{ color: '#9ca3af', fontSize: 12 }}>—</span>
                  )}
                </td>
                <td>{statusDot(user.account_status)}</td>
                <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{fmtWallet(user.wallet_balance)}</td>
                <td style={{ fontSize: 12, color: '#6b7280' }}>{fmtDate(user.date_joined)}</td>
                <td style={{ fontSize: 12, color: '#6b7280' }}>{fmtDate(user.last_login)}</td>
                <td>
                  <div className="ad-um-actions">
                    <button className="ad-um-action-btn" onClick={() => onView(user)} title="View profile">
                      <Eye size={13} /> View
                    </button>

                    {user.role === 'seller' && user.verification_status === 'pending' && (
                      <button className="ad-um-action-btn ad-um-action-btn--verify" onClick={() => onVerify(user.id)} title="Verify seller">
                        <CheckCircle size={13} /> Verify
                      </button>
                    )}

                    {user.account_status === 'active' && (
                      <>
                        <button className="ad-um-action-btn ad-um-action-btn--suspend" onClick={() => onSuspend(user.id)} title="Suspend user">
                          <AlertTriangle size={13} /> Suspend
                        </button>
                        <button className="ad-um-action-btn ad-um-action-btn--ban" onClick={() => onBan(user.id)} title="Ban user">
                          <UserX size={13} /> Ban
                        </button>
                      </>
                    )}

                    {user.account_status !== 'active' && (
                      <button className="ad-um-action-btn ad-um-action-btn--reactivate" onClick={() => onReactivate(user.id)} title="Reactivate user">
                        <RotateCcw size={13} /> Reactivate
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
