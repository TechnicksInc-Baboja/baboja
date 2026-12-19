import { Briefcase, CheckCircle, Clock, Inbox, Send } from 'lucide-react'
import KpiCard from './KpiCard'

const STATUS_PRESENTATION = {
  open: { label: 'Open', color: '#FF6B35', bg: '#FFF0EB' },
  matched: { label: 'Matched', color: '#6366f1', bg: '#EEF2FF' },
  accepted: { label: 'Accepted', color: '#10b981', bg: '#ECFDF5' },
  cancelled: { label: 'Cancelled', color: '#DC2626', bg: '#FEF2F2' },
  pending: { label: 'Pending', color: '#D97706', bg: '#FFFBEB' },
  rejected: { label: 'Rejected', color: '#DC2626', bg: '#FEF2F2' },
  withdrawn: { label: 'Withdrawn', color: '#6B7280', bg: '#F1F3F5' },
  expired: { label: 'Expired', color: '#6B7280', bg: '#F1F3F5' },
}

export default function StatsPanel({ role, stats = null, statusBreakdown = {}, failed = false }) {
  const isSeller = role === 'seller'
  const num = (value) => (value == null ? '—' : String(value))
  const cards = isSeller
    ? [
        { label: 'Total Offers', value: num(stats?.seller?.total_offers), icon: Send, color: '#FF6B35', bg: '#FFF0EB' },
        { label: 'Pending', value: num(statusBreakdown.pending), icon: Clock, color: '#D97706', bg: '#FFFBEB' },
        { label: 'Accepted', value: num(stats?.seller?.accepted_offers), icon: CheckCircle, color: '#10b981', bg: '#ECFDF5' },
      ]
    : [
        { label: 'Active Demands', value: num(stats?.buyer?.active_requests), icon: Briefcase, color: '#FF6B35', bg: '#FFF0EB' },
        { label: 'Offers Received', value: num(stats?.buyer?.offers_received), icon: Inbox, color: '#6366f1', bg: '#EEF2FF' },
        { label: 'Pending Offers', value: num(stats?.buyer?.pending_offers), icon: Clock, color: '#D97706', bg: '#FFFBEB' },
      ]
  const statuses = Object.entries(statusBreakdown)
    .filter(([status, count]) => count > 0 && STATUS_PRESENTATION[status])

  return (
    <div className="stats-panel">
      {failed && <p className="stats-note">Couldn't load your stats right now. Figures will appear after a refresh.</p>}
      <div className="stats-section">
        <h3 className="db-section-title">Overview</h3>
        <div className="kpi-grid">
          {cards.map(({ label, value, icon, color, bg }) => (
            <KpiCard key={label} icon={icon} label={label} value={value} color={color} bg={bg} />
          ))}
        </div>
      </div>
      {statuses.length > 0 && (
        <div className="stats-section">
          <h3 className="db-section-title">{isSeller ? 'Offer Status' : 'Request Status'}</h3>
          <div className="db-status-list">
            {statuses.map(([status, count]) => {
              const style = STATUS_PRESENTATION[status]
              return (
                <div key={status} className="db-status-row">
                  <span className="db-status-pill" style={{ color: style.color, background: style.bg }}>
                    {style.label}
                  </span>
                  <strong className="db-status-count">{count}</strong>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
