interface Alert {
  id: number
  user_email: string | null
  user_name: string | null
  title: string
  description: string
  severity: string
  status: string
  created_at: string
}

interface Props {
  alerts: Alert[]
  onAction: (alert: Alert) => void
  compact?: boolean
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const SEV_COLORS: Record<string, string> = {
  critical: 'risk-alert-dot-critical',
  high: 'risk-alert-dot-high',
  medium: 'risk-alert-dot-medium',
  low: 'risk-alert-dot-low',
}

export default function AlertsFeed({ alerts, onAction, compact }: Props) {
  if (!alerts || alerts.length === 0) return <div className="risk-alert-empty">No alerts to display.</div>

  const displayed = compact ? alerts.slice(0, 8) : alerts

  return (
    <div className="risk-alert-list">
      {displayed.map((a) => (
        <div key={a.id} className="risk-alert-item" onClick={() => onAction(a)}>
          <div className={`risk-alert-dot ${SEV_COLORS[a.severity] || 'risk-alert-dot-medium'}`} />
          <div className="risk-alert-content">
            <div className="risk-alert-title">{a.title}</div>
            {a.description && <div className="risk-alert-desc">{a.description}</div>}
            <div className="risk-alert-meta">
              <span className={`risk-alert-badge risk-alert-badge-${a.status}`}>{a.status}</span>
              {a.user_name && <span>{a.user_name}</span>}
              <span>{formatDate(a.created_at)}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
