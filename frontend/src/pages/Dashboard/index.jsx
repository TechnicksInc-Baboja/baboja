import { useState, useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { ShoppingBag, Store } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useRightPanel } from '../../context/RightPanelContext'
import RecentActivity from './RecentActivity'
import TopCategories from './TopCategories'
import BuyerDashboard from './BuyerDashboard'
import SellerDashboard from './SellerDashboard'
import './Dashboard.css'

export default function DashboardPage() {
  const { isBuyer, isSeller, isStaffOnly } = useApp()
  const { setPanelContent } = useRightPanel()
  const [activeTab, setActiveTab] = useState('buyer')
  const hasBothRoles = isBuyer && isSeller

  useEffect(() => {
    if (!hasBothRoles) {
      setPanelContent(<><RecentActivity /><TopCategories /></>, '', 'Activity &amp; Categories')
    }
    return () => setPanelContent(null)
  }, [hasBothRoles, setPanelContent])

  if (isStaffOnly) return <Navigate to="/admin" replace />

  if (hasBothRoles) {
    return (
      <div className="d-role-container">
        <div className="d-tabs">
          <button
            className={`d-tab ${activeTab === 'buyer' ? 'd-tab--active' : ''}`}
            onClick={() => setActiveTab('buyer')}
          >
            <ShoppingBag size={16} />
            Buyer Dashboard
          </button>
          <button
            className={`d-tab ${activeTab === 'seller' ? 'd-tab--active' : ''}`}
            onClick={() => setActiveTab('seller')}
          >
            <Store size={16} />
            Seller Dashboard
          </button>
        </div>
        {activeTab === 'buyer' ? <BuyerDashboard /> : <SellerDashboard />}
      </div>
    )
  }

  if (isBuyer) return <BuyerDashboard />
  if (isSeller) return <SellerDashboard />

  return null
}