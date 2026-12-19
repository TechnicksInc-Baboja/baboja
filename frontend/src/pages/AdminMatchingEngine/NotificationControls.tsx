import { Bell } from 'lucide-react'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
}

export default function NotificationControls({ config, onChange }: Props) {
  return (
    <div className="ame-card">
      <div className="ame-card-header">
        <h3><Bell size={16} /> Notification Controls</h3>
      </div>
      <div className="ame-card-body">
        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Wave Notifications</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.enable_wave_notifications}
              onChange={e => onChange('enable_wave_notifications', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Push Notifications</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.notif_push_enabled}
              onChange={e => onChange('notif_push_enabled', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Email Notifications</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.notif_email_enabled}
              onChange={e => onChange('notif_email_enabled', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Rate Limit (per hour)
          </label>
          <input
            type="number"
            min={1}
            max={1000}
            value={config.notif_rate_limit_per_hour}
            onChange={e => onChange('notif_rate_limit_per_hour', parseInt(e.target.value) || 60)}
            className="ame-input"
          />
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Spam Prevention Mode</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.notif_spam_mode}
              onChange={e => onChange('notif_spam_mode', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>
        <p style={{ fontSize: 12, color: '#9ca3af', margin: '4px 0 0' }}>
          When enabled, notifications are suppressed for recipients with more than 5 unread notifications.
        </p>
      </div>
    </div>
  )
}
