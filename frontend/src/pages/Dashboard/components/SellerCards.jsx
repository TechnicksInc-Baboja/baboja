import { X, Star, Shield, Clock, BadgeCheck } from 'lucide-react'

export default function SellerCards({ seller, onClose }) {
  if (!seller) return null

  const profile = seller
  const trustScore = profile.trust_score ?? profile.average_rating ?? 0

  return (
    <div className="sc-overlay" onClick={onClose}>
      <div className="sc-card" onClick={(e) => e.stopPropagation()}>
        <div className="sc-card-header">
          <div className="sc-avatar-lg">
            {profile.business_name?.[0] ?? 'S'}
          </div>
          <div className="sc-card-info">
            <h4 className="sc-business-name">{profile.business_name ?? 'Unknown Seller'}</h4>
            <span className="sc-email">{profile.email ?? ''}</span>
          </div>
          <button className="sc-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sc-stats-row">
          <div className="sc-stat">
            <Star size={16} color="#F59E0B" />
            <div>
              <span className="sc-stat-value">{trustScore}</span>
              <span className="sc-stat-label">Trust Score</span>
            </div>
          </div>
          <div className="sc-stat">
            <Shield size={16} color="#6366f1" />
            <div>
              <span className="sc-stat-value">{profile.total_orders ?? 0}</span>
              <span className="sc-stat-label">Orders</span>
            </div>
          </div>
          <div className="sc-stat">
            <Clock size={16} color="#10b981" />
            <div>
              <span className="sc-stat-value">{profile.completed_orders ?? 0}</span>
              <span className="sc-stat-label">Completed</span>
            </div>
          </div>
        </div>

        {profile.bio && <p className="sc-bio">{profile.bio}</p>}

        {profile.skills && profile.skills.length > 0 && (
          <div className="sc-skills">
            {profile.skills.map((s) => (
              <span key={s} className="sc-skill-tag">{s}</span>
            ))}
          </div>
        )}

        <div className="sc-meta">
          <BadgeCheck size={14} color="#10b981" />
          <span>{profile.verified ? 'Verified Seller' : 'Unverified'}</span>
          {profile.member_since && (
            <>
              <span className="sc-meta-sep">·</span>
              <span>Member since {new Date(profile.member_since).toLocaleDateString()}</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
