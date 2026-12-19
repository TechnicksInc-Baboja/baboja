import type { FC } from 'react'

interface DemandCardSkeletonProps {
  showFollow?: boolean
  showMessage?: boolean
  showReviews?: boolean
  showOffer?: boolean
}

const DemandCardSkeleton: FC<DemandCardSkeletonProps> = ({
  showFollow = false,
  showMessage = false,
  showReviews = false,
  showOffer = false,
}) => (
  <div className="df-card df-skeleton" aria-hidden="true">
    <div className="df-card-inner">
      <div className="df-header">
        <div className="df-avatar df-skeleton-shimmer df-skeleton-avatar" />
        <div className="df-header-info">
          <div className="df-header-top">
            <div className="df-skeleton-shimmer df-skeleton-name" />
            <div className="df-skeleton-shimmer df-skeleton-badge" />
          </div>
          <div className="df-header-meta">
            <div className="df-skeleton-shimmer df-skeleton-meta df-skeleton-meta--location" />
            <span className="df-header-meta-dot">•</span>
            <div className="df-skeleton-shimmer df-skeleton-meta df-skeleton-meta--time" />
          </div>
        </div>
        <div className="df-skeleton-shimmer df-skeleton-menu" />
      </div>
      <div className="df-images">
        <div className="df-image-single df-skeleton-image">
          <div className="df-skeleton-shimmer df-skeleton-image-fill" />
        </div>
      </div>
      <div className="df-body">
        <div className="df-skeleton-shimmer df-skeleton-title" />
        <div className="df-skeleton-shimmer df-skeleton-description" />
        <div className="df-skeleton-shimmer df-skeleton-description df-skeleton-description--short" />
        <div className="df-body-details">
          <div className="df-skeleton-shimmer df-skeleton-budget" />
          <div className="df-skeleton-shimmer df-skeleton-quantity" />
        </div>
        <div className="df-body-tags">
          <div className="df-skeleton-shimmer df-skeleton-chip" />
          <div className="df-skeleton-shimmer df-skeleton-chip df-skeleton-chip--short" />
        </div>
      </div>
      <div className="df-footer">
        <div className="df-footer-stats">
          <div className="df-footer-stat">
            <div className="df-skeleton-shimmer df-skeleton-stat-icon" />
            <div className="df-skeleton-shimmer df-skeleton-stat-label" />
          </div>
          {showMessage && (
            <div className="df-footer-stat">
              <div className="df-skeleton-shimmer df-skeleton-stat-icon" />
              <div className="df-skeleton-shimmer df-skeleton-stat-label df-skeleton-stat-label--short" />
            </div>
          )}
          {showReviews && (
            <div className="df-footer-stat">
              <div className="df-skeleton-shimmer df-skeleton-stat-icon" />
              <div className="df-skeleton-shimmer df-skeleton-stat-label df-skeleton-stat-label--short" />
            </div>
          )}
          <div className="df-footer-stat">
            <div className="df-skeleton-shimmer df-skeleton-stat-icon" />
            <div className="df-skeleton-shimmer df-skeleton-stat-label" />
          </div>
        </div>
        <div className="df-footer-actions">
          {showFollow && (
            <div className="df-footer-action df-skeleton-footer-action">
              <div className="df-skeleton-shimmer df-skeleton-action-icon" />
              <div className="df-skeleton-shimmer df-skeleton-action-label" />
            </div>
          )}
          {[0, 1, 2].map((index) => (
            <div className="df-footer-action df-skeleton-footer-action" key={index}>
              <div className="df-skeleton-shimmer df-skeleton-action-icon" />
              <div className="df-skeleton-shimmer df-skeleton-action-label" />
            </div>
          ))}
          {showOffer && (
            <div className="df-footer-offer-btn df-skeleton-footer-primary">
              <div className="df-skeleton-shimmer df-skeleton-primary-label" />
              <div className="df-skeleton-shimmer df-skeleton-primary-icon" />
            </div>
          )}
          <div className="df-footer-details-btn df-skeleton-footer-primary">
            <div className="df-skeleton-shimmer df-skeleton-primary-label" />
            <div className="df-skeleton-shimmer df-skeleton-primary-icon" />
          </div>
        </div>
      </div>
    </div>
  </div>
)

export default DemandCardSkeleton
