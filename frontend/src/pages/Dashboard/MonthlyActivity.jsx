/** @param {{ data?: { month: string, count: number }[] | undefined }} props */
export default function MonthlyActivity({ data = [] }) {
  if (!data || data.length === 0) {
    return (
      <div className="sp-section">
        <h3 className="sp-section-title">Monthly Activity</h3>
        <p className="sp-empty">No activity data yet.</p>
      </div>
    )
  }

  const maxCount = Math.max(...data.map((d) => d.count), 1)

  const formatMonth = (ym) => {
    const [, m] = ym.split('-')
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return months[parseInt(m, 10) - 1]
  }

  return (
    <div className="sp-section">
      <h3 className="sp-section-title">Monthly Activity</h3>
      <div className="ma-chart">
        {data.map((d) => {
          const pct = (d.count / maxCount) * 100
          return (
            <div key={d.month} className="ma-column">
              <span className="ma-value">{d.count}</span>
              <div className="ma-bar-track">
                <div className="ma-bar" style={{ height: `${pct}%` }} />
              </div>
              <span className="ma-label">{formatMonth(d.month)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
