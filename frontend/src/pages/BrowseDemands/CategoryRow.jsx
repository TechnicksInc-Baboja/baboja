import { useRef, useState, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import MarketplaceCard from './MarketplaceCard'

function getScrollAmount(row) {
  const card = row.querySelector('.mc-card--grid')
  const cardW = card?.offsetWidth ?? 280
  const gap = 12
  return Math.round((cardW + gap) * 2)
}

export default function CategoryRow({ category, demands, matchScores, scoresEstimated, savedIds, onSave, onSelect, onMessage }) {
  const rowRef = useRef(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(true)

  const checkScroll = useCallback(() => {
    const el = rowRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4)
  }, [])

  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    el.addEventListener('scroll', checkScroll, { passive: true })
    checkScroll()
    const ro = new ResizeObserver(checkScroll)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', checkScroll)
      ro.disconnect()
    }
  }, [checkScroll, demands])

  const scroll = (dir) => {
    const el = rowRef.current
    if (!el) return
    const amount = getScrollAmount(el)
    el.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' })
  }

  const sectionId = 'cat-' + category.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')

  return (
    <section className="bd-category-section" id={sectionId}>
      <div className="bd-category-header">
        <h3>{category}</h3>
        <span className="bd-category-count">{demands.length} demand{demands.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="bd-category-row-wrapper">
        {canScrollLeft && (
          <button className="bd-scroll-arrow bd-scroll-arrow--left" onClick={() => scroll('left')} aria-label="Scroll left">
            <ChevronLeft size={16} strokeWidth={2.5} />
          </button>
        )}
        <div className="bd-category-row" ref={rowRef}>
          {demands.map((d, i) => (
            <MarketplaceCard
              key={d.id}
              demand={d}
              matchScore={matchScores[d.id] ?? 50}
              estimated={scoresEstimated}
              index={i}
              viewMode="grid"
              onSelect={onSelect}
              onSave={onSave}
              onMessage={onMessage}
              isSaved={savedIds.has(d.id)}
            />
          ))}
        </div>
        {canScrollRight && (
          <button className="bd-scroll-arrow bd-scroll-arrow--right" onClick={() => scroll('right')} aria-label="Scroll right">
            <ChevronRight size={16} strokeWidth={2.5} />
          </button>
        )}
      </div>
    </section>
  )
}

export function CategoryRowSkeleton({ count = 4, isSeller = false }) {
  return (
    <section className="bd-category-section bd-category-section--skeleton" aria-hidden="true">
      <div className="bd-category-header">
        <div className="bd-skeleton-category-title" />
        <div className="bd-skeleton-category-count" />
      </div>
      <div className="bd-category-row">
        {Array.from({ length: count }, (_, index) => (
          <div className="mc-card mc-card--grid mc-card--skeleton" key={index}>
            <div className="mc-img-wrap mc-img-wrap--grid">
              <div className="skeleton-pulse mc-skeleton-image" />
              <div className="skeleton-pulse mc-skeleton-urgency" />
            </div>
            <div className="mc-body">
              <div className="mc-skeleton-title">
                <div className="skeleton-pulse" />
                <div className="skeleton-pulse" />
              </div>
              <div className="skeleton-pulse mc-skeleton-price" />
              <div className="mc-location-row">
                <div className="skeleton-pulse mc-skeleton-location-icon" />
                <div className="skeleton-pulse mc-skeleton-location-text" />
              </div>
              <div className="skeleton-pulse mc-skeleton-buyer" />
              <div className="mc-grid-footer">
                <div className="skeleton-pulse mc-skeleton-match" />
                <div className="mc-grid-actions">
                  <div className="mc-action-btn mc-action-btn--icon mc-skeleton-icon-action">
                    <div className="skeleton-pulse" />
                  </div>
                  {isSeller && (
                    <>
                      <div className="mc-action-btn mc-action-btn--icon mc-skeleton-icon-action">
                        <div className="skeleton-pulse" />
                      </div>
                      <div className="mc-action-btn mc-action-btn--primary mc-skeleton-offer-action">
                        <div className="skeleton-pulse" />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
