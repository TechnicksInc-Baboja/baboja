interface DemandsHeaderProps {
  totalDemands: number
  moderationDistribution: Record<string, number>
  onModerationFilter: (v: string) => void
}

const CATEGORIES = [
  { key: 'pending_review', label: 'Pending Review', color: '#eab308', bg: 'rgba(250,204,21,0.12)' },
  { key: 'approved', label: 'Approved', color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
  { key: 'rejected', label: 'Rejected', color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
  { key: 'revision_requested', label: 'Revision Requested', color: '#f97316', bg: 'rgba(249,115,22,0.12)' },
  { key: 'flagged', label: 'Flagged', color: '#a855f7', bg: 'rgba(168,85,247,0.12)' },
  { key: 'hidden', label: 'Hidden', color: '#64748b', bg: 'rgba(148,163,184,0.08)' },
]

export default function DemandsHeader({ totalDemands, moderationDistribution, onModerationFilter }: DemandsHeaderProps) {
  return (
    <div className="ad-dm-header">
      <div className="ad-dm-header-content">
        <div className="ad-dm-header-left">
          <h1>Demand Moderation</h1>
          <p><strong>{totalDemands}</strong> total demand listings</p>
          <div className="ad-dm-pills">
            <button
              className="ad-dm-pill"
              style={{ background: 'rgba(148,163,184,0.12)', color: '#94a3b8' }}
              onClick={() => onModerationFilter('')}
            >
              <span className="ad-dm-pill-count">{totalDemands}</span> All
            </button>
            {CATEGORIES.map((cat) => {
              const count = moderationDistribution[cat.key] || 0
              if (count === 0) return null
              return (
                <button
                  key={cat.key}
                  className="ad-dm-pill"
                  style={{ background: cat.bg, color: cat.color }}
                  onClick={() => onModerationFilter(cat.key)}
                >
                  <span className="ad-dm-pill-count">{count}</span> {cat.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
