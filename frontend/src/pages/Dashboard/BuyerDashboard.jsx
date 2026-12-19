import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import StatsPanel from './StatsPanel'
import WelcomeBanner from './WelcomeBanner'
import QuickActions from './QuickActions'
import useDashboardStats from './useDashboardStats'
import DemandStatusTracker from './components/DemandStatusTracker'
import OfferTimeline from './components/OfferTimeline'
import DashboardNotice from './DashboardNotice'

export default function BuyerDashboard() {
  const nav = useNavigate()
  const { user } = useApp()
  const { stats, statusBreakdown, failed } = useDashboardStats('buyer')
  const [selectedDemand, setSelectedDemand] = useState(null)
  const name = user?.first_name || user?.name?.split(' ')[0] || 'there'

  return (
    <div className="db-page">
      <WelcomeBanner name={name} role="buyer" avatar={user?.avatar} />
      <DashboardNotice />
      <StatsPanel role="buyer" stats={stats} statusBreakdown={statusBreakdown} failed={failed} />
      <QuickActions role="buyer" />
      <div className="db-section">
        <DemandStatusTracker
          onSelectDemand={(d) => setSelectedDemand(d)}
          onCreateDemand={() => nav('/buyer-requests/create')}
          onManageDemands={() => nav('/buyer-requests')}
        />
      </div>
      {selectedDemand && (
        <div className="db-section">
          <OfferTimeline demand={selectedDemand} />
        </div>
      )}
    </div>
  )
}
