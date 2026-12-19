interface EscrowsHeaderProps {
  totalEscrows: number
  totalVolume: string
  averageAmount: string
  statusDistribution: Record<string, number>
  onStatusFilter: (v: string) => void
}

const CATEGORIES = [
  { key: 'active', label: 'Active Escrows', statuses: ['pending', 'verification_pending', 'verified', 'funded', 'locked'], color: '#3b82f6', bg: 'rgba(59,130,246,0.12)' },
  { key: 'released', label: 'Released Escrows', statuses: ['released'], color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
  { key: 'refunded', label: 'Refunded Escrows', statuses: ['refunded'], color: '#f97316', bg: 'rgba(249,115,22,0.12)' },
  { key: 'disputed', label: 'Disputed Escrows', statuses: ['disputed', 'under_review'], color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
  { key: 'pending', label: 'Pending Escrows', statuses: ['pending'], color: '#94a3b8', bg: 'rgba(148,163,184,0.12)' },
]

export default function EscrowsHeader({ totalEscrows, totalVolume, averageAmount, statusDistribution, onStatusFilter }: EscrowsHeaderProps) {
  const categoryCount = (statuses: string[]) =>
    statuses.reduce((sum, s) => sum + (statusDistribution[s] || 0), 0)

  return (
    <div className="ad-es-header">
      <div className="ad-es-header-content">
        <div className="ad-es-header-left">
          <h1>Escrow Management</h1>
          <p>
            <strong>{totalEscrows}</strong> total escrows · <strong>₦{parseFloat(totalVolume).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong> total volume
          </p>
          <div className="ad-es-pills">
            {CATEGORIES.map((cat) => {
              const count = categoryCount(cat.statuses)
              if (count === 0) return null
              return (
                <button
                  key={cat.key}
                  className="ad-es-pill"
                  style={{ background: cat.bg, color: cat.color, border: 'none', cursor: 'pointer' }}
                  onClick={() => {
                    if (cat.key === 'active') onStatusFilter('')
                    else onStatusFilter(cat.statuses[0]!)
                  }}
                  title={`Click to filter ${cat.label.toLowerCase()}`}
                >
                  <span className="ad-es-pill-count">{count}</span> {cat.label}
                </button>
              )
            })}
          </div>
        </div>
        <div className="ad-es-header-stats">
          <div className="ad-es-header-stat">
            <div className="ad-es-header-stat-value">₦{parseFloat(averageAmount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div className="ad-es-header-stat-label">Avg Escrow</div>
          </div>
          <div className="ad-es-header-stat">
            <div className="ad-es-header-stat-value">{totalEscrows}</div>
            <div className="ad-es-header-stat-label">Total Escrows</div>
          </div>
        </div>
      </div>
    </div>
  )
}
