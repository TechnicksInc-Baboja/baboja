import { Settings } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

interface AnalyticsData {
  total_wallets: number
  total_balance: string
  status_distribution: Record<string, number>
  transactions_today: number
  transaction_volume_today: string
  transactions_this_week: number
  transactions_this_month: number
}

export default function WalletsHeader({ analytics }: { analytics: AnalyticsData | undefined }) {
  const nav = useNavigate()
  const balance = analytics ? parseFloat(analytics.total_balance) : 0
  return (
    <div className="ad-wl-header">
      <div className="ad-wl-header-content">
        <div className="ad-wl-header-left">
          <h1>Wallet Operations Center</h1>
          <p>
            <strong>{(analytics?.total_wallets ?? 0).toLocaleString()}</strong> wallets ·{' '}
            <strong>₦{balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong> total balance ·{' '}
            <strong>{(analytics?.transactions_today ?? 0).toLocaleString()}</strong> transactions today
          </p>
        </div>
        <div className="ad-wl-header-stats">
          <div className="ad-wl-header-stat">
            <div className="ad-wl-header-stat-value">{(analytics?.transactions_this_week ?? 0).toLocaleString()}</div>
            <div className="ad-wl-header-stat-label">This Week</div>
          </div>
          <div className="ad-wl-header-stat">
            <div className="ad-wl-header-stat-value">{(analytics?.transactions_this_month ?? 0).toLocaleString()}</div>
            <div className="ad-wl-header-stat-label">This Month</div>
          </div>
          <button className="ad-wl-settings-btn" onClick={() => nav('/admin/wallet-settings')} title="Wallet Settings">
            <Settings size={18} strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  )
}
