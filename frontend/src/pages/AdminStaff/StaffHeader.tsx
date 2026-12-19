interface StaffStats {
  total: number
  active: number
  inactive: number
  role_counts: Record<string, number>
}

interface Props {
  stats: StaffStats | null
}

export default function StaffHeader({ stats }: Props) {
  return (
    <div className="as-header">
      <div className="as-header-content">
        <div className="as-header-left">
          <h1>Staff Management</h1>
          <p>Manage staff with role-based access for Chief and Staff members</p>
        </div>
        {stats && (
          <div className="as-header-right">
            <div className="as-header-stats">
              <div className="as-header-stat">
                <div className="as-header-stat-value">{stats.total}</div>
                <div className="as-header-stat-label">Total</div>
              </div>
              <div className="as-header-stat">
                <div className="as-header-stat-value" style={{ color: '#10b981' }}>{stats.active}</div>
                <div className="as-header-stat-label">Active</div>
              </div>
              <div className="as-header-stat">
                <div className="as-header-stat-value" style={{ color: '#ef4444' }}>{stats.inactive}</div>
                <div className="as-header-stat-label">Inactive</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
