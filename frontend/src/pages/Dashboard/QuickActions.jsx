import { useNavigate } from 'react-router-dom'
import { PlusCircle, Search, FileText, MessageCircle, User } from 'lucide-react'

const BUYER_ACTIONS = [
  { label: 'Create Demand',  icon: PlusCircle,  to: '/buyer-requests/create', color: '#FF6B35', bg: '#FFF0EB' },
  { label: 'My Demands',     icon: FileText,    to: '/buyer-requests',        color: '#6366f1', bg: '#EEF2FF' },
  { label: 'Chat',           icon: MessageCircle, to: '/chat',                color: '#10b981', bg: '#ECFDF5' },
]

const SELLER_ACTIONS = [
  { label: 'Browse Demands', icon: Search,      to: '/browse',               color: '#FF6B35', bg: '#FFF0EB' },
  { label: 'My Offers',      icon: FileText,    to: '/offers',               color: '#6366f1', bg: '#EEF2FF' },
  { label: 'Chat',           icon: MessageCircle, to: '/chat',                color: '#10b981', bg: '#ECFDF5' },
  { label: 'Account',        icon: User,        to: '/profile',               color: '#D97706', bg: '#FFFBEB' },
]

export default function QuickActions({ role }) {
  const nav = useNavigate()
  const actions = role === 'seller' ? SELLER_ACTIONS : BUYER_ACTIONS

  return (
    <div className="qa-section">
      <h3 className="db-section-title">Quick Actions</h3>
      <div className="qa-grid">
        {actions.map(({ label, icon: Icon, to, color, bg }) => (
          <button key={label} className="qa-card" onClick={() => nav(to)}>
            <div className="qa-icon" style={{ background: bg, color }}>
              <Icon size={20} strokeWidth={1.8} />
            </div>
            <span className="qa-label">{label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
