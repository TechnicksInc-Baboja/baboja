export default function KpiCard({ icon: Icon, label, value, color, bg, trend, size }) {
  return (
    <div className={`kpi-card${size === 'sm' ? ' kpi-card--sm' : ''}`}>
      <div className="kpi-card-top">
        <div className="kpi-icon" style={{ background: bg, color }}>
          <Icon size={size === 'sm' ? 16 : 20} strokeWidth={1.8} />
        </div>
        {trend != null && (
          <span className="kpi-trend" style={{ color: trend >= 0 ? '#10b981' : '#DC2626' }}>
            {trend >= 0 ? '+' : ''}{trend}%
          </span>
        )}
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
    </div>
  )
}
