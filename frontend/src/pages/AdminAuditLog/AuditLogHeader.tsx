import type { AuditLogStats } from './index'

interface Props {
  stats: AuditLogStats | null
}

export default function AuditLogHeader({ stats }: Props) {
  return (
    <div className="aa-header">
      <div className="aa-header-content">
        <div className="aa-header-left">
          <h1>Audit Log</h1>
          <p>Immutable, enterprise-grade record of all admin actions across the platform.</p>
        </div>
        <div className="aa-header-right">
          <div className="aa-header-stat">
            <div className="aa-header-stat-value">{(stats?.total ?? 0).toLocaleString()}</div>
            <div className="aa-header-stat-label">Total Events</div>
          </div>
          <div className="aa-header-stat">
            <div className="aa-header-stat-value">{stats?.today_count ?? 0}</div>
            <div className="aa-header-stat-label">Today</div>
          </div>
          <div className="aa-header-stat">
            <div className="aa-header-stat-value">{Object.keys(stats?.group_counts ?? {}).length}</div>
            <div className="aa-header-stat-label">Categories</div>
          </div>
        </div>
      </div>
    </div>
  )
}
