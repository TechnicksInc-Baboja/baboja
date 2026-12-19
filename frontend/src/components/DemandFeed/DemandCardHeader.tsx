import { MoreHorizontal } from 'lucide-react'
import { useState, type FC } from 'react'
import { timeAgo } from '../../utils/helpers'

interface DemandCardHeaderProps {
  buyerName: string
  buyerAvatar: string | null
  location: string
  createdAt: string
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length >= 2) {
    return (parts[0]?.charAt(0) ?? '') + (parts[1]?.charAt(0) ?? '')
  }
  return name.charAt(0).toUpperCase()
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #6366f1, #8b5cf6)',
  'linear-gradient(135deg, #3b82f6, #06b6d4)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f59e0b, #d97706)',
  'linear-gradient(135deg, #ef4444, #dc2626)',
  'linear-gradient(135deg, #ec4899, #d946ef)',
]

const DemandCardHeader: FC<DemandCardHeaderProps> = ({ buyerName, buyerAvatar, location, createdAt }) => {
  // buyer_name can be temporarily absent while pages hydrate incrementally —
  // render without crashing instead of reading .length on undefined.
  const name = buyerName ?? 'Anonymous Buyer'
  const gradientIndex = name.length % AVATAR_GRADIENTS.length
  const gradient = AVATAR_GRADIENTS[gradientIndex]
  const [imgError, setImgError] = useState(false)
  const showImg = buyerAvatar && !imgError

  return (
    <div className="df-header">
      <div className="df-avatar" style={showImg ? undefined : { background: gradient }}>
        {showImg ? (
          <img src={buyerAvatar} alt={name} className="df-avatar-img" onError={() => setImgError(true)} />
        ) : (
          <span className="df-avatar-initials">{getInitials(name)}</span>
        )}
      </div>
      <div className="df-header-info">
        <div className="df-header-top">
          <span className="df-buyer-name">{name}</span>
          <span className="df-buyer-badge">Buyer</span>
        </div>
        <div className="df-header-meta">
          <span>{location}</span>
          <span className="df-header-meta-dot">•</span>
          <span>{timeAgo(createdAt)}</span>
        </div>
      </div>
      <button className="df-header-menu" aria-label="More actions">
        <MoreHorizontal size={18} strokeWidth={1.5} />
      </button>
    </div>
  )
}

export default DemandCardHeader
