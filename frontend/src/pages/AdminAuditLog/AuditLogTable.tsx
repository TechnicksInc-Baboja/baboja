import type { AuditLogEntry } from './index'

interface Props {
  logs: AuditLogEntry[]
  onSelect: (log: AuditLogEntry) => void
}

const GROUP_CLASS: Record<string, string> = {
  wallet: 'aa-group-wallet', escrow: 'aa-group-escrow',
  user: 'aa-group-user', staff: 'aa-group-staff',
  moderation: 'aa-group-moderation',
}

const STATUS_CLASS: Record<string, string> = {
  success: 'aa-status-success', failure: 'aa-status-failure',
  pending: 'aa-status-pending',
}

function fmtTime(d: string) {
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function AuditLogTable({ logs, onSelect }: Props) {
  if (logs.length === 0) return (
    <div className="aa-table-wrap">
      <div className="aa-table-card">
        <div className="aa-empty">No audit log entries match the current filters.</div>
      </div>
    </div>
  )

  return (
    <div className="aa-table-wrap">
      <div className="aa-table-card">
        <table className="aa-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Group</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Target</th>
              <th>Resource</th>
              <th>Description</th>
              <th>IP Address</th>
              <th>Status</th>
              <th>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id} onClick={() => onSelect(log)}>
                <td className="aa-cell-mono" style={{ color: '#64748b' }}>#{log.id}</td>
                <td><span className={`aa-group-badge ${GROUP_CLASS[log.action_group] || ''}`}>{log.action_group}</span></td>
                <td style={{ fontWeight: 500, textTransform: 'capitalize' }}>{log.action.replace(/_/g, ' ')}</td>
                <td style={{ color: '#94a3b8' }}>{log.actor_name}</td>
                <td style={{ color: '#94a3b8' }}>{log.target_name}</td>
                <td style={{ color: '#64748b', fontSize: 11 }}>{log.resource_ref || log.resource_type || '—'}</td>
                <td className="aa-cell-truncate" style={{ color: '#94a3b8' }}>{log.description || '—'}</td>
                <td className="aa-cell-mono" style={{ color: '#64748b' }}>{log.ip_address || '—'}</td>
                <td><span className={`aa-status-badge ${STATUS_CLASS[log.status] || ''}`}>{log.status}</span></td>
                <td style={{ color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>{fmtTime(log.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
