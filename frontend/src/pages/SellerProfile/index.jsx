import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, Calendar, Package, CheckCircle, AlertTriangle, ChevronDown, ChevronUp, RefreshCw, Users } from 'lucide-react'
import { reviewService, followService } from '../../services'
import SellerRatingWidget from '../../components/SellerRatingWidget'
import ReviewCard from '../../components/ReviewCard'

export default function SellerProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const [profile, setProfile] = useState(null)
  const [reviews, setReviews] = useState([])
  const [followers, setFollowers] = useState([])
  const [loading, setLoading] = useState(true)
  const [, setReviewsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showAllReviews, setShowAllReviews] = useState(false)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    setError(null)
    Promise.all([
      reviewService.getSellerProfile(id).catch((err) => {
        console.warn('Seller profile API unavailable', err.message)
        return null
      }),
      reviewService.getSellerReviews(id).then((res) => {
        const items = Array.isArray(res) ? res : (res.results ?? [])
        return items
      }).catch(() => []),
      followService.sellerFollowers(id).then((res) => {
        return Array.isArray(res) ? res : (res.results ?? [])
      }).catch(() => []),
    ]).then(([profileData, reviewsData, followerData]) => {
      if (profileData) {
        setProfile(profileData)
      } else {
        setError('Seller not found.')
      }
      setReviews(reviewsData)
      setFollowers(followerData)
    }).finally(() => {
      setLoading(false)
      setReviewsLoading(false)
    })
  }, [id])

  if (loading) {
    return (
      <div className="sp-page">
        <div className="sp-loading"><div className="br-spinner" /><span>Loading seller profile...</span></div>
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div className="sp-page">
        <div className="sp-error">
          <AlertTriangle size={24} />
          <p>{error || 'Seller not found.'}</p>
          <button className="br-retry-btn" onClick={() => window.location.reload()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    )
  }

  const displayedReviews = showAllReviews ? reviews : reviews.slice(0, 5)

  return (
    <div className="sp-page">
      <button className="sp-back" onClick={() => nav(-1)}>
        <ArrowLeft size={16} /> Back
      </button>

      {/* Profile Header */}
      <div className="sp-header">
        <div className="sp-avatar">
          {profile.avatar ? (
            <img src={profile.avatar} alt={profile.business_name || 'Seller'} />
          ) : (
            (profile.first_name || 'S').charAt(0).toUpperCase()
          )}
        </div>
        <div className="sp-header-info">
          <h1 className="sp-name">
            {profile.business_name || `${profile.first_name} ${profile.last_name}`.trim() || 'Seller'}
          </h1>
          <div className="sp-badges">
            {profile.verification_status === 'verified' && (
              <span className="sp-badge sp-badge--verified">
                <Shield size={12} /> Verified
              </span>
            )}
            {profile.verification_status === 'pending' && (
              <span className="sp-badge sp-badge--pending">Pending Verification</span>
            )}
            {profile.is_verified && (
              <span className="sp-badge sp-badge--id-verified">ID Verified</span>
            )}
          </div>
          {profile.business_description && (
            <p className="sp-description">{profile.business_description}</p>
          )}
        </div>
      </div>

      {/* Stats Row */}
      <div className="sp-stats">
        <div className="sp-stat-card">
          <Calendar size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{new Date(profile.date_joined).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })}</span>
          <span className="sp-stat-label">Joined</span>
        </div>
        <div className="sp-stat-card">
          <Package size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_completed_orders ?? 0}</span>
          <span className="sp-stat-label">Completed Orders</span>
        </div>
        <div className="sp-stat-card">
          <CheckCircle size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_successful_escrows ?? 0}</span>
          <span className="sp-stat-label">Escrow Releases</span>
        </div>
        <div className="sp-stat-card">
          <AlertTriangle size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_disputes ?? 0}</span>
          <span className="sp-stat-label">Disputes</span>
        </div>
        <div className="sp-stat-card">
          <Users size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.follower_count ?? followers.length}</span>
          <span className="sp-stat-label">Buyers Following</span>
        </div>
      </div>

      {/* Scores */}
      <div className="sp-scores">
        <div className="sp-score-card sp-score-card--primary">
          <span className="sp-score-label">Overall Rating</span>
          <span className="sp-score-value">{profile.overall_rating ?? '—'}</span>
          <SellerRatingWidget rating={profile.overall_rating} size={18} showValue={false} />
          <span className="sp-score-count">{profile.total_reviews ?? 0} reviews</span>
        </div>
        <div className="sp-score-card">
          <span className="sp-score-label">Honesty</span>
          <span className="sp-score-value">{profile.honesty_score ?? '—'}</span>
          <div className="sp-score-bar">
            <div className="sp-score-bar-fill" style={{ width: `${((profile.honesty_score ?? 0) / 5) * 100}%` }} />
          </div>
        </div>
        <div className="sp-score-card">
          <span className="sp-score-label">Transparency</span>
          <span className="sp-score-value">{profile.transparency_score ?? '—'}</span>
          <div className="sp-score-bar">
            <div className="sp-score-bar-fill" style={{ width: `${((profile.transparency_score ?? 0) / 5) * 100}%` }} />
          </div>
        </div>
        <div className="sp-score-card">
          <span className="sp-score-label">Reliability</span>
          <span className="sp-score-value">{profile.reliability_score ?? '—'}</span>
          <div className="sp-score-bar">
            <div className="sp-score-bar-fill" style={{ width: `${((profile.reliability_score ?? 0) / 5) * 100}%` }} />
          </div>
        </div>
      </div>

      {profile.trust_score != null && (
        <div className="sp-scores" style={{ marginTop: 0 }}>
          <div className="sp-score-card sp-score-card--primary" style={{ flex: '1 1 100%' }}>
            <span className="sp-score-label">Matching Trust Score</span>
            <span className="sp-score-value">{profile.trust_score}</span>
            <div className="sp-score-bar">
              <div className="sp-score-bar-fill" style={{
                width: `${profile.trust_score}%`,
                background: profile.trust_score >= 70 ? '#10b981' : profile.trust_score >= 40 ? '#f59e0b' : '#ef4444',
              }} />
            </div>
          </div>
        </div>
      )}

      {/* Supplier intelligence (Phase 2) — shown only when the seller has supplied data */}
      {(profile.availability || profile.specialization_names?.length ||
        profile.operating_state || profile.cities_served ||
        profile.category_capacities?.length) && (
        <div className="sp-supplier">
          <h2 className="sp-reviews-title">Supply Information</h2>
          <div className="sp-supplier-grid">
            {profile.availability && (
              <div className="sp-supplier-cell">
                <span className="sp-supplier-label">Availability</span>
                <span className={`sp-availability sp-availability--${profile.availability}`}>
                  {{
                    available: 'Available',
                    limited_capacity: 'Limited Capacity',
                    busy: 'Busy',
                    unavailable: 'Unavailable',
                  }[profile.availability] ?? profile.availability}
                </span>
              </div>
            )}
            {!!profile.specialization_names?.length && (
              <div className="sp-supplier-cell">
                <span className="sp-supplier-label">Specialises In</span>
                <div className="sp-supplier-chips">
                  {profile.specialization_names.map(c => (
                    <span key={c.id} className="sp-supplier-chip">{c.name}</span>
                  ))}
                </div>
              </div>
            )}
            {!!profile.secondary_category_names?.length && (
              <div className="sp-supplier-cell">
                <span className="sp-supplier-label">Also Supplies</span>
                <div className="sp-supplier-chips">
                  {profile.secondary_category_names.map(c => (
                    <span key={c.id} className="sp-supplier-chip sp-supplier-chip--soft">{c.name}</span>
                  ))}
                </div>
              </div>
            )}
            {(profile.operating_state || profile.operating_city) && (
              <div className="sp-supplier-cell">
                <span className="sp-supplier-label">Operating From</span>
                <span>{[profile.operating_city, profile.operating_state].filter(Boolean).join(', ')}</span>
              </div>
            )}
            {(profile.states_served || profile.cities_served || profile.supports_nationwide) && (
              <div className="sp-supplier-cell">
                <span className="sp-supplier-label">Coverage</span>
                <span>
                  {profile.supports_nationwide ? 'Nationwide delivery.' : ' '}
                  {[profile.states_served, profile.cities_served].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}
            {!!profile.category_capacities?.length && (
              <div className="sp-supplier-cell sp-supplier-cell--wide">
                <span className="sp-supplier-label">Fulfilment Capacity</span>
                <div className="sp-capacity-list">
                  {profile.category_capacities.map(c => (
                    <div key={c.category_id} className="sp-capacity-row">
                      <span className="sp-capacity-cat">{c.category_name}</span>
                      <span>Max supply: {c.max_supply_qty ?? '—'}</span>
                      <span>Min order: {c.min_order_qty ?? '—'}</span>
                      {c.estimated_fulfilment_days && <span>{c.estimated_fulfilment_days} days</span>}
                      {c.supports_partial_fulfilment && <span>Partial OK</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="sp-meta-stats">
        <div className="sp-meta-stat">
          <span className="sp-meta-label">Escrow Success Rate</span>
          <span className="sp-meta-value">{profile.escrow_success_rate != null ? `${profile.escrow_success_rate}%` : '—'}</span>
        </div>
        <div className="sp-meta-stat">
          <span className="sp-meta-label">Dispute Rate</span>
          <span className="sp-meta-value">{profile.dispute_rate != null ? `${profile.dispute_rate}%` : '—'}</span>
        </div>
        <div className="sp-meta-stat">
          <span className="sp-meta-label">Positive Reviews</span>
          <span className="sp-meta-value">{profile.positive_review_pct != null ? `${profile.positive_review_pct}%` : '—'}</span>
        </div>
      </div>

      <div className="sp-followers">
        <h2 className="sp-reviews-title">
          Buyers following ({profile.follower_count ?? followers.length})
        </h2>
        {followers.length === 0 ? (
          <p className="sp-reviews-empty">No buyers following yet.</p>
        ) : (
          <div className="sp-followers-list">
            {followers.map((buyer) => (
              <div className="sp-follower-row" key={buyer.id}>
                <button
                  type="button"
                  className="sp-follower-avatar"
                  onClick={() => nav(`/buyers/${buyer.id}/profile`)}
                  aria-label={`View ${buyer.name}'s profile`}
                >
                  {buyer.avatar
                    ? <img src={buyer.avatar} alt={buyer.name} />
                    : (buyer.name || '?').charAt(0).toUpperCase()}
                </button>
                <div className="sp-follower-info">
                  <span className="sp-follower-name">{buyer.name}</span>
                  {buyer.is_verified && (
                    <span className="sp-badge sp-badge--verified">
                      <Shield size={10} /> Verified
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reviews Section */}
      <div className="sp-reviews">
        <h2 className="sp-reviews-title">
          Reviews ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="sp-reviews-empty">No reviews yet.</p>
        ) : (
          <>
            <div className="sp-reviews-list">
              {displayedReviews.map((review) => (
                <ReviewCard key={review.id} review={review} showReport={true} />
              ))}
            </div>
            {reviews.length > 5 && (
              <button className="sp-reviews-toggle" onClick={() => setShowAllReviews(!showAllReviews)}>
                {showAllReviews ? 'Show less' : `Show all ${reviews.length} reviews`}
                {showAllReviews ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            )}
          </>
        )}
      </div>

    </div>
  )
}
