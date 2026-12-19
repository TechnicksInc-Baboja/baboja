import type { FC, RefObject } from 'react'
import type { DemandItem } from './types'
import DemandCard from './DemandCard'
import DemandCardSkeleton from './DemandCardSkeleton'
import { Loader2, ArrowUp } from 'lucide-react'

interface DemandFeedProps {
  demands: DemandItem[]
  loading: boolean
  viewMode: 'list' | 'grid'
  onViewDetails: (id: number) => void
  onOffer?: (id: number) => void
  offerLabel?: string
  onSocialAction: () => void
  onFollow?: (demand: DemandItem) => void
  onMessage?: (demand: DemandItem) => void
  onViewBuyerReviews?: (buyerId: number) => void
  isSeller?: boolean
  surface?: string | undefined
  hasMore: boolean
  loadingMore: boolean
  newCount: number
  onLoadNew: () => void
  sentinelRef?: RefObject<HTMLDivElement | null>
}

const DemandFeed: FC<DemandFeedProps> = ({
  demands,
  loading,
  viewMode,
  onViewDetails,
  onOffer,
  offerLabel,
  onSocialAction,
  onFollow,
  onMessage,
  onViewBuyerReviews,
  isSeller,
  surface,
  hasMore,
  loadingMore,
  newCount,
  onLoadNew,
  sentinelRef,
}) => {
  if (loading) {
    return (
      <div
        className={`df-feed${viewMode === 'grid' ? ' df-feed--grid' : ''}`}
        role="status"
        aria-label="Loading demands"
        aria-busy="true"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <DemandCardSkeleton
            key={i}
            showFollow={Boolean(isSeller && onFollow)}
            showMessage={Boolean(isSeller && onMessage)}
            showReviews={Boolean(isSeller && onViewBuyerReviews)}
            showOffer={Boolean(onOffer)}
          />
        ))}
      </div>
    )
  }

  return (
    <div className={`df-feed${viewMode === 'grid' ? ' df-feed--grid' : ''}`}>
      {newCount > 0 && (
        <button className="df-new-post-banner" onClick={onLoadNew}>
          <ArrowUp size={15} strokeWidth={2.5} />
          {newCount} New Demand{newCount !== 1 ? 's' : ''}
        </button>
      )}

      {demands.map((d, i) => (
        <DemandCard
          key={d.id}
          demand={d}
          index={i}
          onViewDetails={onViewDetails}
          onOffer={onOffer}
          offerLabel={offerLabel}
          onSocialAction={onSocialAction}
          onFollow={onFollow}
          onMessage={onMessage}
          onViewBuyerReviews={onViewBuyerReviews}
          isSeller={isSeller}
          surface={surface}
        />
      ))}

      {loadingMore && (
        <div className="df-load-more">
          <Loader2 size={18} className="df-load-more-spinner" />
          <span>Loading more demands…</span>
        </div>
      )}

      {!hasMore && demands.length > 0 && (
        <div className="df-infinite-end">
          <span>You're all caught up</span>
          <span className="df-infinite-end-sub">New demands will appear here</span>
        </div>
      )}

      {hasMore && !loadingMore && (
        <div ref={sentinelRef} className="df-sentinel" />
      )}
    </div>
  )
}

export default DemandFeed
