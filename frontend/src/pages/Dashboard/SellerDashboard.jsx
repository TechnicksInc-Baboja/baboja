import { useApp } from '../../context/AppContext'
import StatsPanel from './StatsPanel'
import WelcomeBanner from './WelcomeBanner'
import QuickActions from './QuickActions'
import useDashboardStats from './useDashboardStats'
import MatchOpportunitiesFeed from './components/MatchOpportunitiesFeed'
import DashboardNotice from './DashboardNotice'

export default function SellerDashboard() {
  const { user } = useApp()
  const { stats, statusBreakdown, failed } = useDashboardStats('seller')
  const name = user?.first_name || user?.name?.split(' ')[0] || 'there'

  return (
    <div className="db-page">
      <WelcomeBanner name={name} role="seller" avatar={user?.avatar} />
      <DashboardNotice />
      <StatsPanel role="seller" stats={stats} statusBreakdown={statusBreakdown} failed={failed} />
      <QuickActions role="seller" />
      <div className="db-section">
        <h3 className="db-section-title">Matching Opportunities</h3>
        <MatchOpportunitiesFeed />
      </div>
    </div>
  )
}
