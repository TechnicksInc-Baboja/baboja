import type { AuditLogEntry } from './index'

interface Props {
  logs: AuditLogEntry[]
  onSelect: (log: AuditLogEntry) => void
}

const DOT_CLASS: Record<string, string> = {
  wallet: 'aa-timeline-dot-wallet', escrow: 'aa-timeline-dot-escrow',
  user: 'aa-timeline-dot-user', staff: 'aa-timeline-dot-staff',
  moderation: 'aa-timeline-dot-moderation',
}

function fmtTime(d: string) {
  return new Date(d).toLocaleString('en-US', { hour: '2-digit', minute: '2-digit' })
}

function groupByDate(logs: AuditLogEntry[]): [string, AuditLogEntry[]][] {
  const groups: Record<string, AuditLogEntry[]> = {}
  const today = new Date()
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1)

  for (const log of logs) {
    const d = new Date(log.created_at)
    let label: string
    if (d.toDateString() === today.toDateString()) label = 'Today'
    else if (d.toDateString() === yesterday.toDateString()) label = 'Yesterday'
    else label = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
    const bucket = groups[label] ?? (groups[label] = [])
    bucket.push(log)
  }
  return Object.entries(groups)
}

export default function AuditLogTimeline({ logs, onSelect }: Props) {
  if (logs.length === 0) return (
    <div className="aa-table-wrap">
      <div className="aa-table-card">
        <div className="aa-empty">No audit log entries match the current filters.</div>
      </div>
    </div>
  )

  const groups = groupByDate(logs)

  return (
    <div className="aa-timeline">
      {groups.map(([dateLabel, entries]) => (
        <div key={dateLabel} className="aa-timeline-group">
          <div className="aa-timeline-date">{dateLabel} <span style={{ color: '#64748b', fontWeight: 400 }}>({entries.length})</span></div>
          <div className="aa-timeline-card">
            {entries.map((log) => (
              <div key={log.id} className="aa-timeline-item" onClick={() => onSelect(log)}>
                <div className={`aa-timeline-dot ${DOT_CLASS[log.action_group] || ''}`} />
                <div className="aa-timeline-content">
                  <div className="aa-timeline-action">{log.action.replace(/_/g, ' ')} <span className="aa-group-badge" style={{ marginLeft: 8, fontSize: 9 }}>{log.action_group}</span></div>
                  {log.description && <div className="aa-timeline-desc">{log.description}</div>}
                  <div className="aa-timeline-meta">
                    <span>by {log.actor_name}</span>
                    {log.target_name !== '—' && <span>→ {log.target_name}</span>}
                    <span>{fmtTime(log.created_at)}</span>
                    {log.ip_address && <span>IP: {log.ip_address}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
