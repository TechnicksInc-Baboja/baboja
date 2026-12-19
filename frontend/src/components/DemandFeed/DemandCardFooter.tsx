import { Eye, Send, Heart, Repeat2, Share2, UserPlus, UserCheck, MessageCircle, Star } from 'lucide-react'
import type { FC } from 'react'

interface DemandCardFooterProps {
  totalViews: number
  offerCount: number
  onViewDetails: () => void
  onOffer?: () => void
  offerLabel?: string
  onSocialAction: () => void
  onFollow?: (() => void) | undefined
  isFollowing?: boolean | undefined
  onMessage?: (() => void) | undefined
  onViewBuyerReviews?: (() => void) | undefined
  isSeller?: boolean | undefined
  canFollow?: boolean | undefined
}

const DemandCardFooter: FC<DemandCardFooterProps> = ({ totalViews, offerCount, onViewDetails, onOffer, offerLabel = 'Offer', onSocialAction, onFollow, isFollowing = false, onMessage, onViewBuyerReviews, isSeller, canFollow = false }) => {
  return (
    <div className="df-footer">
      <div className="df-footer-stats">
        <span className="df-footer-stat">
          <Eye />
          {totalViews} Views
        </span>
        {isSeller && onMessage && (
          <span className="df-footer-stat df-footer-stat--message" onClick={onMessage}>
            <MessageCircle size={14} />
            Message
          </span>
        )}
        {isSeller && onViewBuyerReviews && (
          <button type="button" className="df-footer-stat df-footer-stat--reviews" onClick={onViewBuyerReviews}>
            <Star size={14} />
            Reviews
          </button>
        )}
        <span className="df-footer-stat">
          <Send />
          {offerCount} {offerCount === 1 ? 'Offer' : 'Offers'}
        </span>
      </div>
      <div className="df-footer-actions">
        {isSeller && canFollow && onFollow && (
          <button
            type="button"
            className={`df-footer-action${isFollowing ? ' df-footer-action--active' : ''}`}
            onClick={onFollow}
            aria-pressed={isFollowing}
            aria-label={isFollowing ? 'Following' : 'Follow'}
            title={isFollowing ? 'Following' : 'Follow'}
          >
            {isFollowing
              ? <UserCheck size={16} strokeWidth={1.5} />
              : <UserPlus size={16} strokeWidth={1.5} />}
            <span className="df-footer-action-label">{isFollowing ? 'Following' : 'Follow'}</span>
          </button>
        )}
        <button className="df-footer-action" onClick={onSocialAction} aria-label="Like" title="Like">
          <Heart size={16} strokeWidth={1.5} />
          <span className="df-footer-action-label">Like</span>
        </button>
        <button className="df-footer-action" onClick={onSocialAction} aria-label="Repost" title="Repost">
          <Repeat2 size={16} strokeWidth={1.5} />
          <span className="df-footer-action-label">Repost</span>
        </button>
        <button className="df-footer-action" onClick={onSocialAction} aria-label="Share" title="Share">
          <Share2 size={16} strokeWidth={1.5} />
          <span className="df-footer-action-label">Share</span>
        </button>
        {onOffer && (
          <button
            className="df-footer-offer-btn"
            onClick={onOffer}
            title={offerLabel}
          >
            <Send size={16} aria-hidden="true" />
            <span className="df-footer-offer-label">{offerLabel}</span>
          </button>
        )}
        <button
          className={`df-footer-details-btn${onOffer ? ' df-footer-details-btn--secondary' : ''}`}
          onClick={onViewDetails}
          aria-label="View demand details"
          title="View demand details"
        >
          <Eye size={16} aria-hidden="true" />
          <span className="df-footer-details-label">View</span>
        </button>
      </div>
    </div>
  )
}

export default DemandCardFooter
