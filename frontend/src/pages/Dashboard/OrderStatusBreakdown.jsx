const STATUS_STYLES = {
  pending:                     { label: 'Pending',              color: '#D97706', bg: '#FFFBEB' },
  pending_payment:             { label: 'Pending Payment',      color: '#D97706', bg: '#FFFBEB' },
  escrow_funded:               { label: 'Escrow Funded',        color: '#2563EB', bg: '#EFF6FF' },
  processing:                  { label: 'Processing',           color: '#2563EB', bg: '#EFF6FF' },
  ready_for_delivery:          { label: 'Ready for Delivery',   color: '#9333EA', bg: '#F3E8FF' },
  shipped:                     { label: 'Shipped',              color: '#7C3AED', bg: '#FAF5FF' },
  delivered:                   { label: 'Delivered',            color: '#0D9488', bg: '#F0FDFA' },
  awaiting_buyer_confirmation: { label: 'Awaiting Confirmation',color: '#D97706', bg: '#FFFBEB' },
  released:                    { label: 'Released',             color: '#0891B2', bg: '#ECFEFF' },
  completed:                   { label: 'Completed',            color: '#16A34A', bg: '#F0FDF4' },
  cancelled:                   { label: 'Cancelled',            color: '#DC2626', bg: '#FEF2F2' },
  refunded:                    { label: 'Refunded',             color: '#DC2626', bg: '#FEF2F2' },
  disputed:                    { label: 'Disputed',             color: '#991B1B', bg: '#FEF2F2' },
  frozen:                      { label: 'Frozen',               color: '#3730A3', bg: '#E0E7FF' },
  paused:                      { label: 'Paused',               color: '#6B21A8', bg: '#F3E8FF' },
}

const ORDER_KEYS = ['pending', 'pending_payment', 'escrow_funded', 'processing', 'ready_for_delivery', 'shipped', 'delivered', 'awaiting_buyer_confirmation', 'released', 'completed', 'cancelled', 'refunded', 'disputed', 'frozen', 'paused']

export default function OrderStatusBreakdown({ breakdown = {} }) {
  const total = ORDER_KEYS.reduce((sum, k) => sum + (breakdown[k] || 0), 0)
  const hasData = total > 0

  return (
    <div className="sp-section">
      <h3 className="sp-section-title">Order Status Breakdown</h3>
      {!hasData ? (
        <p className="sp-empty">No orders yet.</p>
      ) : (
        <>
          <div className="osb-bar">
            {ORDER_KEYS.map((key) => {
              const count = breakdown[key] || 0
              if (count === 0) return null
              const style = STATUS_STYLES[key]
              const pct = ((count / total) * 100).toFixed(1)
              return (
                <div
                  key={key}
                  className="osb-segment"
                  style={{ width: `${pct}%`, background: style.bg, borderLeft: `3px solid ${style.color}` }}
                  title={`${style.label}: ${count} (${pct}%)`}
                />
              )
            })}
          </div>
          <div className="osb-legend">
            {ORDER_KEYS.map((key) => {
              const count = breakdown[key] || 0
              if (count === 0) return null
              const style = STATUS_STYLES[key]
              return (
                <div key={key} className="osb-legend-item">
                  <span className="osb-legend-dot" style={{ background: style.color }} />
                  <span className="osb-legend-label">{style.label}</span>
                  <span className="osb-legend-count">{count}</span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
