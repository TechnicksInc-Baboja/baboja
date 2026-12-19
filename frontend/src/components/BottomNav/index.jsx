import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Home, BarChart3, Zap, Package, MessageCircle, User, Plus, Shield, Users, Wallet, TrendingUp } from 'lucide-react'
import { useApp } from '../../context/AppContext'

export default function BottomNav() {
  const { isBuyer, isStaffOnly } = useApp()
  const nav = useNavigate()
  const location = useLocation()
  const isAdminArea = isStaffOnly && location.pathname.startsWith('/admin')

  if (isAdminArea) {
    const tabs = [
      { label: 'Dashboard', icon: Shield, to: '/admin', end: true },
      { label: 'Orders', icon: Package, to: '/admin/orders' },
      { label: 'Users', icon: Users, to: '/admin/users' },
      { label: 'Wallets', icon: Wallet, to: '/admin/wallets' },
      { label: 'Analytics', icon: TrendingUp, to: '/admin/analytics' },
    ]

    return (
      <nav className="bottom-nav">
        {tabs.map(({ label, icon: Icon, to, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `bn-item${isActive ? ' bn-item--active' : ''}`
            }
          >
            <Icon size={20} strokeWidth={1.8} />
            <span className="bn-label">{label}</span>
          </NavLink>
        ))}
      </nav>
    )
  }

  if (isBuyer) {
    const linkClass = ({ isActive }) =>
      `bn-item${isActive ? ' bn-item--active' : ''}`
    return (
      <nav className="bottom-nav">
        <NavLink to="/dashboard" className={linkClass}>
          <Home size={20} strokeWidth={1.8} />
          <span className="bn-label">Dashboard</span>
        </NavLink>
        <NavLink to="/buyer-requests" className={linkClass}>
          <BarChart3 size={20} strokeWidth={1.8} />
          <span className="bn-label">My Posts</span>
        </NavLink>
        <button
          className="bn-plus"
          onClick={() => nav('/buyer-requests/create')}
          aria-label="Post New Demand"
        >
          <Plus size={26} strokeWidth={2.5} />
        </button>
        <NavLink to="/orders" className={linkClass}>
          <Package size={20} strokeWidth={1.8} />
          <span className="bn-label">Orders</span>
        </NavLink>
        <NavLink to="/profile" className={linkClass}>
          <User size={20} strokeWidth={1.8} />
          <span className="bn-label">Profile</span>
        </NavLink>
      </nav>
    )
  }

  const tabs = [
    { label: 'Dashboard', icon: Home,          to: '/dashboard' },
    { label: 'Offers',    icon: Zap,           to: '/offers' },
    { label: 'Orders',   icon: Package,       to: '/orders' },
    { label: 'Messages', icon: MessageCircle, to: '/messages' },
    { label: 'Profile',  icon: User,          to: '/profile' },
  ]

  return (
    <nav className="bottom-nav">
      {tabs.map(({ label, icon: Icon, to, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `bn-item${isActive ? ' bn-item--active' : ''}`
          }
        >
          <Icon size={20} strokeWidth={1.8} />
          <span className="bn-label">{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}
