interface DisputesHeaderProps {
  totalDisputes: number
  statusDistribution: Record<string, number>
  onStatusFilter: (v: string) => void
}

const CATEGORIES = [
  { key: 'open', label: 'Open', color: '#3b82f6', bg: 'rgba(59,130,246,0.12)' },
  { key: 'reviewing', label: 'Reviewing', color: '#eab308', bg: 'rgba(250,204,21,0.12)' },
  { key: 'resolved', label: 'Resolved', color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
  { key: 'rejected', label: 'Rejected', color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
]

export default function DisputesHeader({ totalDisputes, statusDistribution, onStatusFilter }: DisputesHeaderProps) {
  return (
    <div className="ad-rd-header">
      <div className="ad-rd-header-content">
        <div className="ad-rd-header-left">
          <h1>Dispute Resolution Center</h1>
          <p><strong>{totalDisputes}</strong> total disputes</p>
          <div className="ad-rd-pills">
            <button
              className="ad-rd-pill"
              style={{ background: 'rgba(148,163,184,0.12)', color: '#94a3b8' }}
              onClick={() => onStatusFilter('')}
            >
              <span className="ad-rd-pill-count">{totalDisputes}</span> All
            </button>
            {CATEGORIES.map((cat) => {
              const count = statusDistribution[cat.key] || 0
              if (count === 0) return null
              return (
                <button
                  key={cat.key}
                  className="ad-rd-pill"
                  style={{ background: cat.bg, color: cat.color }}
                  onClick={() => onStatusFilter(cat.key)}
                >
                  <span className="ad-rd-pill-count">{count}</span> {cat.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
