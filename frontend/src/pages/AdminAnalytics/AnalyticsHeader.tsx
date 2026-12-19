import { ChartNoAxesCombined, Download, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'

const PERIODS = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
]

interface AnalyticsHeaderProps {
  period: string
  onPeriodChange: (period: string) => void
  dateFrom: string
  dateTo: string
  onFromChange: (v: string) => void
  onToChange: (v: string) => void
  onExport: () => void
  loading: boolean
  onRefresh: () => void
  dateRangeValid: boolean
}

export default function AnalyticsHeader({
  period, onPeriodChange,
  dateFrom, dateTo,
  onFromChange, onToChange,
  onExport,
  loading, onRefresh, dateRangeValid,
}: AnalyticsHeaderProps) {
  return (
    <div className="aa-header">
      <div className="aa-header-content">
        <div className="aa-eyebrow"><ChartNoAxesCombined size={15} /> PLATFORM PERFORMANCE</div>
        <div className="aa-header-top">
          <h1>Marketplace Analytics</h1>
          <button className="aa-refresh-btn" onClick={onRefresh} disabled={loading || !dateRangeValid}>
            <RefreshCw size={13} className={loading ? 'aa-spin' : ''} />
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
        <p>Demand growth, offer activity, escrow volume, wallet transactions, user acquisition, revenue &amp; conversion</p>

        <div className="aa-period-bar">
          <div className="aa-period-tabs">
            {PERIODS.map(p => (
              <button
                key={p.key}
                type="button"
                aria-pressed={period === p.key}
                className={`aa-period-tab${period === p.key ? ' aa-period-tab--active' : ''}`}
                onClick={() => onPeriodChange(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <label className="aa-date">
            <span>From</span>
            <input
              type="date"
              className="aa-date-input"
              value={dateFrom}
              onChange={e => onFromChange(e.target.value)}
              aria-label="Analytics start date"
            />
          </label>
          <label className="aa-date">
            <span>To</span>
            <input
              type="date"
              className="aa-date-input"
              value={dateTo}
              onChange={e => onToChange(e.target.value)}
              aria-label="Analytics end date"
            />
          </label>

          <button className="aa-export-btn" onClick={onExport}>
            <Download size={14} /> Export
          </button>
          <Link to="/admin/revenue" className="aa-revenue-link">Revenue report</Link>
        </div>
      </div>
    </div>
  )
}
