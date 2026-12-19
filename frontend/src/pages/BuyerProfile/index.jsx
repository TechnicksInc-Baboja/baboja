import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, Calendar, Package, AlertTriangle, Award, ChevronDown, ChevronUp, RefreshCw, ShoppingCart, Users, UserPlus, UserCheck } from 'lucide-react'
import { reviewService, followService } from '../../services'
import { useApp } from '../../context/AppContext'
import SellerRatingWidget from '../../components/SellerRatingWidget'
import ReviewCard from '../../components/ReviewCard'

export default function BuyerProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { isAuthenticated, isBuyer, isSeller } = useApp()
  const [profile, setProfile] = useState(null)
  const [reviews, setReviews] = useState([])
  const [followers, setFollowers] = useState([])
  const [followingBusyId, setFollowingBusyId] = useState(null)
  const [profileFollowBusy, setProfileFollowBusy] = useState(false)
  const [profileFollowError, setProfileFollowError] = useState('')
  const [loading, setLoading] = useState(true)
  const [, setReviewsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showAllReviews, setShowAllReviews] = useState(false)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    setError(null)
    Promise.all([
      reviewService.getBuyerProfile(id).catch((err) => {
        console.warn('Buyer profile API unavailable', err.message)
        return null
      }),
      reviewService.getBuyerReviews(id).then((res) => {
        const items = Array.isArray(res) ? res : (res.results ?? [])
        return items
      }).catch(() => []),
      followService.buyerFollowers(id).then((res) => {
        return Array.isArray(res) ? res : (res.results ?? [])
      }).catch(() => []),
    ]).then(([profileData, reviewsData, followerData]) => {
      if (profileData) {
        setProfile(profileData)
      } else {
        setError('Buyer not found.')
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
        <div className="sp-loading"><div className="br-spinner" /><span>Loading buyer profile...</span></div>
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div className="sp-page">
        <div className="sp-error">
          <AlertTriangle size={24} />
          <p>{error || 'Buyer not found.'}</p>
          <button className="br-retry-btn" onClick={() => window.location.reload()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    )
  }

  const displayedReviews = showAllReviews ? reviews : reviews.slice(0, 5)
  const canFollowBack = isAuthenticated && isBuyer

  const handleFollowBack = async (seller) => {
    if (followingBusyId) return
    setFollowingBusyId(seller.id)
    try {
      const res = await followService.toggle(seller.id)
      const following = res?.following ?? !seller.is_following
      setFollowers((rows) => rows.map((row) => (
        row.id === seller.id ? { ...row, is_following: following } : row
      )))
    } catch (err) {
      console.warn('Follow back failed', err.message)
    } finally {
      setFollowingBusyId(null)
    }
  }

  const handleFollowBuyer = async () => {
    if (!id || profileFollowBusy) return
    setProfileFollowBusy(true)
    setProfileFollowError('')
    try {
      const res = await followService.toggle(id)
      const following = Boolean(res?.following)
      setProfile((current) => {
        const wasFollowing = Boolean(current?.seller_is_following)
        const change = following === wasFollowing ? 0 : following ? 1 : -1
        return {
          ...current,
          seller_is_following: following,
          follower_count: Math.max(0, (Number(current?.follower_count) || 0) + change),
        }
      })
    } catch (err) {
      setProfileFollowError(err?.data?.detail || err?.message || 'Could not update follow. Please try again.')
    } finally {
      setProfileFollowBusy(false)
    }
  }

  return (
    <div className="sp-page">
      <button className="sp-back" onClick={() => nav(-1)}>
        <ArrowLeft size={16} /> Back
      </button>

      <div className="sp-header">
        <div className="sp-avatar">
          {profile.avatar ? (
            <img src={profile.avatar} alt={profile.first_name || 'Buyer'} />
          ) : (
            (profile.first_name || 'B').charAt(0).toUpperCase()
          )}
        </div>
        <div className="sp-header-info">
          <h1 className="sp-name">
            {`${profile.first_name} ${profile.last_name}`.trim() || 'Buyer'}
          </h1>
          <div className="sp-badges">
            {profile.is_verified && (
              <span className="sp-badge sp-badge--verified">
                <Shield size={12} /> Verified
              </span>
            )}
          </div>
          {profile.bio && (
            <p className="sp-description">{profile.bio}</p>
          )}
          {isAuthenticated && isSeller && (
            <div className="sp-profile-follow">
              {profile.seller_can_follow || profile.seller_is_following ? (
                <button
                  type="button"
                  className={`sp-follow-back-btn${profile.seller_is_following ? ' sp-follow-back-btn--active' : ''}`}
                  onClick={handleFollowBuyer}
                  disabled={profileFollowBusy}
                  aria-pressed={Boolean(profile.seller_is_following)}
                >
                  {profile.seller_is_following ? <UserCheck size={14} /> : <UserPlus size={14} />}
                  {profileFollowBusy ? 'Updating…' : profile.seller_is_following ? 'Following' : 'Follow Buyer'}
                </button>
              ) : (
                <p className="sp-follow-note">You can follow this buyer after completing an order with them.</p>
              )}
              {profileFollowError && <p className="sp-follow-error" role="alert">{profileFollowError}</p>}
            </div>
          )}
        </div>
      </div>

      <div className="sp-stats">
        <div className="sp-stat-card">
          <Calendar size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{new Date(profile.date_joined).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })}</span>
          <span className="sp-stat-label">Joined</span>
        </div>
        <div className="sp-stat-card">
          <ShoppingCart size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_orders_placed ?? 0}</span>
          <span className="sp-stat-label">Orders Placed</span>
        </div>
        <div className="sp-stat-card">
          <Package size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_completed_orders ?? 0}</span>
          <span className="sp-stat-label">Completed</span>
        </div>
        <div className="sp-stat-card">
          <Award size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.total_reviews ?? 0}</span>
          <span className="sp-stat-label">Reviews</span>
        </div>
        <div className="sp-stat-card">
          <Users size={18} className="sp-stat-icon" />
          <span className="sp-stat-value">{profile.follower_count ?? followers.length}</span>
          <span className="sp-stat-label">Sellers Following</span>
        </div>
      </div>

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

      <div className="sp-meta-stats">
        <div className="sp-meta-stat">
          <span className="sp-meta-label">Positive Reviews</span>
          <span className="sp-meta-value">{profile.positive_review_pct != null ? `${profile.positive_review_pct}%` : '—'}</span>
        </div>
      </div>

      <div className="sp-followers">
        <h2 className="sp-reviews-title">
          Sellers following ({profile.follower_count ?? followers.length})
        </h2>
        {followers.length === 0 ? (
          <p className="sp-reviews-empty">No sellers following yet.</p>
        ) : (
          <div className="sp-followers-list">
            {followers.map((seller) => (
              <div className="sp-follower-row" key={seller.id}>
                <button
                  type="button"
                  className="sp-follower-avatar"
                  onClick={() => nav(`/sellers/${seller.id}/profile`)}
                  aria-label={`View ${seller.name}'s profile`}
                >
                  {seller.avatar
                    ? <img src={seller.avatar} alt={seller.name} />
                    : seller.name.charAt(0).toUpperCase()}
                </button>
                <div className="sp-follower-info">
                  <span className="sp-follower-name">{seller.name}</span>
                  {seller.is_verified && (
                    <span className="sp-badge sp-badge--verified">
                      <Shield size={10} /> Verified
                    </span>
                  )}
                </div>
                {canFollowBack && (
                  <button
                    type="button"
                    className={`sp-follow-back-btn${seller.is_following ? ' sp-follow-back-btn--active' : ''}`}
                    onClick={() => handleFollowBack(seller)}
                    disabled={followingBusyId === seller.id}
                    aria-pressed={seller.is_following}
                  >
                    {seller.is_following
                      ? <UserCheck size={14} />
                      : <UserPlus size={14} />}
                    {seller.is_following ? 'Following' : 'Follow back'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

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
