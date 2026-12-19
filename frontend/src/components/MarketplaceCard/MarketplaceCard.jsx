import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { MapPin, Clock, Edit3, Trash2, Eye, Sparkles, Flame } from 'lucide-react'
import { formatCurrency, timeAgo } from '../../utils/helpers'
import { CATEGORY_STYLES } from '../../utils/constants'

const URGENCY_STYLES = {
  urgent: { bg: '#FEF2F2', color: '#DC2626', label: 'Urgent' },
  high:   { bg: '#FFF7ED', color: '#EA580C', label: 'High' },
  medium: { bg: '#FFFBEB', color: '#D97706', label: 'Medium' },
  low:    { bg: '#F0FDF4', color: '#16A34A', label: 'Low' },
}

const STATUS_STYLES = {
  open:      { bg: '#F0FDF4', color: '#16A34A', label: 'Open' },
  matched:   { bg: '#EFF6FF', color: '#2563EB', label: 'Matched' },
  accepted:  { bg: '#FFF7ED', color: '#EA580C', label: 'Accepted' },
  completed: { bg: '#F0FDF4', color: '#059669', label: 'Completed' },
  cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
}

const PLACEHOLDER_GRADIENTS = [
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
  'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
  'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
]

function isNewListing(dateStr) {
  if (!dateStr) return false
  return Date.now() - new Date(dateStr).getTime() < 24 * 60 * 60 * 1000
}

function useLazyImage(src) {
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)
  const imgRef = useRef(null)

  useEffect(() => {
    if (!src) { setLoaded(true); return }
    setLoaded(false); setError(false)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          const img = new Image()
          img.onload = () => setLoaded(true)
          img.onerror = () => { setError(true); setLoaded(true) }
          img.src = src
          observer.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    if (imgRef.current) observer.observe(imgRef.current)
    return () => observer.disconnect()
  }, [src])

  return { imgRef, loaded, error }
}

function LazyImage({ src, alt, className }) {
  const { imgRef, loaded, error } = useLazyImage(src)
  const gradient = PLACEHOLDER_GRADIENTS[Math.abs((src || '').length) % PLACEHOLDER_GRADIENTS.length]

  return (
    <div ref={imgRef} className={`mc-card-img-container${loaded ? ' mc-card-img-container--loaded' : ''}`}>
      {!loaded && (
        <div className="mc-card-img-skeleton" style={{ background: gradient }} />
      )}
      {loaded && !error && src && (
        <img src={src} alt={alt || ''} className={className || 'mc-card-img'} loading="lazy" />
      )}
      {loaded && error && (
        <div className="mc-card-img-skeleton mc-card-img-skeleton--error" style={{ background: gradient }}>
          <span>?</span>
        </div>
      )}
    </div>
  )
}

function BadgeOverlay({ children, position = 'top-left' }) {
  return <span className={`mc-card-badge-overlay mc-card-badge-overlay--${position}`}>{children}</span>
}

export default function MarketplaceCard({
  demand,
  viewMode = 'list',
  index = 0,
  onEdit,
  onDelete,
  isOwner = false,
  showStatus = true,
}) {
  const nav = useNavigate()
  const isGrid = viewMode === 'grid'
  const urgency = URGENCY_STYLES[demand.urgency]
  const status = STATUS_STYLES[demand.status] ?? STATUS_STYLES.open
  const catStyle = CATEGORY_STYLES[demand.category_name]
  const image = demand.images?.[0]?.image || null
  const isHot = (demand.offers_count ?? 0) > 10
  const isNew = isNewListing(demand.created_at)
  const gradient = PLACEHOLDER_GRADIENTS[(demand.id ?? index) % PLACEHOLDER_GRADIENTS.length]

  const handleClick = () => nav(`/buyer-requests/${demand.id}`)

  const sharedProps = {
    layout: true,
    layoutId: `mpc-${demand.id}`,
    className: `mpc-card${isGrid ? ' mpc-card--grid' : ' mpc-card--list'}`,
    onClick: handleClick,
    initial: { opacity: 0, y: 16 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.3, ease: 'easeOut', delay: Math.min(index * 0.03, 0.3) },
    whileHover: isGrid ? { y: -6 } : { x: 4 },
  }

  const gridCard = (
    <motion.div {...sharedProps}>
      <div className="mpc-card-img-wrapper">
        {image ? (
          <LazyImage src={image} alt={demand.title} />
        ) : (
          <div className="mc-card-img-skeleton" style={{ background: gradient }} />
        )}

        <span className="mpc-price-badge">
          {formatCurrency(demand.budget)}
        </span>

        {urgency && (
          <span className="mpc-urgency-badge" style={{ background: urgency.bg, color: urgency.color }}>
            {urgency.label}
          </span>
        )}

        {isHot && <BadgeOverlay position="top-right"><Flame size={11} fill="#f97316" color="#f97316" /> Hot</BadgeOverlay>}
        {isNew && !isHot && <BadgeOverlay position="top-right"><Sparkles size={11} color="#6366f1" /> New</BadgeOverlay>}
      </div>

      <div className="mpc-card-body">
        <h3 className="mpc-card-title">{demand.title}</h3>

        <div className="mpc-card-meta">
          {catStyle && (
            <span className="mpc-cat-tag" style={{ background: catStyle.bg, color: catStyle.color }}>
              {demand.category_name}
            </span>
          )}
          <span className="mpc-meta-item"><MapPin size={11} />{demand.location || '—'}</span>
          <span className="mpc-meta-item"><Clock size={11} />{timeAgo(demand.created_at)}</span>
        </div>

        <div className="mpc-card-footer">
          <div className="mpc-card-stats">
            {(demand.offers_count ?? 0) > 0 && (
              <span className="mpc-offer-count">
                <strong>{demand.offers_count}</strong> {demand.offers_count === 1 ? 'Offer' : 'Offers'}
              </span>
            )}
            {demand.has_new_offers && (
              <span className="mpc-new-offer-dot" title="New offers received">
                <Sparkles size={11} />
              </span>
            )}
          </div>

          <div className="mpc-card-actions" onClick={(e) => e.stopPropagation()}>
            {isOwner && onEdit && (
              <button className="mpc-action-btn" onClick={() => onEdit(demand.id)} title="Edit">
                <Edit3 size={13} />
              </button>
            )}
            {isOwner && onDelete && (
              <button className="mpc-action-btn mpc-action-btn--danger" onClick={() => onDelete(demand.id)} title="Delete">
                <Trash2 size={13} />
              </button>
            )}
            {!isOwner && (
              <button className="mpc-action-btn mpc-action-btn--primary" onClick={handleClick} title="View Request">
                <Eye size={13} /> View
              </button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  )

  const listCard = (
    <motion.div {...sharedProps}>
      <div className="mpc-list-img-wrap">
        {image ? (
          <LazyImage src={image} alt={demand.title} />
        ) : (
          <div className="mc-card-img-skeleton" style={{ background: gradient }} />
        )}
        {isHot && <span className="mpc-list-hot-badge"><Flame size={10} fill="#f97316" color="#f97316" /></span>}
        {isNew && !isHot && <span className="mpc-list-new-badge"><Sparkles size={10} color="#6366f1" /></span>}
      </div>

      <div className="mpc-list-body">
        <div className="mpc-list-row-top">
          <h3 className="mpc-list-title">{demand.title}</h3>
          <div className="mpc-list-badges">
            {urgency && (
              <span className="mpc-badge mpc-badge--urgency" style={{ background: urgency.bg, color: urgency.color }}>
                {urgency.label}
              </span>
            )}
            {showStatus && (
              <span className="mpc-badge" style={{ background: status.bg, color: status.color }}>
                {status.label}
              </span>
            )}
          </div>
        </div>

        <div className="mpc-list-price">{formatCurrency(demand.budget)}</div>

        <div className="mpc-list-meta">
          <span className="mpc-meta-item"><MapPin size={11} />{demand.location || '—'}</span>
          <span className="mpc-meta-item"><Clock size={11} />{timeAgo(demand.created_at)}</span>
          {catStyle && (
            <span className="mpc-cat-tag" style={{ background: catStyle.bg, color: catStyle.color }}>
              {demand.category_name}
            </span>
          )}
        </div>
      </div>

      <div className="mpc-list-right">
        {(demand.offers_count ?? 0) > 0 && (
          <div className="mpc-list-offers">
            <strong>{demand.offers_count}</strong>
            <small>{demand.offers_count === 1 ? 'Offer' : 'Offers'}</small>
          </div>
        )}
        {demand.has_new_offers && (
          <span className="mpc-list-new-tag"><Sparkles size={10} /> New</span>
        )}

        <div className="mpc-list-actions" onClick={(e) => e.stopPropagation()}>
          {isOwner && onEdit && (
            <button className="mpc-action-btn" onClick={() => onEdit(demand.id)} title="Edit">
              <Edit3 size={13} />
            </button>
          )}
          {isOwner && onDelete && (
            <button className="mpc-action-btn mpc-action-btn--danger" onClick={() => onDelete(demand.id)} title="Delete">
              <Trash2 size={13} />
            </button>
          )}
          {!isOwner && (
            <button className="mpc-action-btn mpc-action-btn--primary" onClick={handleClick}>
              <Eye size={13} /> View
            </button>
          )}
        </div>
      </div>
    </motion.div>
  )

  return isGrid ? gridCard : listCard
}

export function MarketplaceCardSkeleton({ viewMode = 'list' }) {
  const isGrid = viewMode === 'grid'
  return (
    <div
      className={`mpc-card mpc-card--skeleton${isGrid ? ' mpc-card--grid' : ' mpc-card--list'}`}
      aria-hidden="true"
    >
      {isGrid ? (
        <>
          <div className="mpc-card-img-wrapper mpc-card-skeleton-img--grid">
            <div className="skeleton-pulse mpc-card-skeleton-image" />
            <div className="skeleton-pulse mpc-card-skeleton-urgency" />
            <div className="skeleton-pulse mpc-card-skeleton-corner" />
            <div className="skeleton-pulse mpc-card-skeleton-price" />
          </div>
          <div className="mpc-card-body">
            <div className="mpc-card-skeleton-title">
              <div className="skeleton-pulse" />
              <div className="skeleton-pulse" />
            </div>
            <div className="mpc-card-meta">
              <div className="skeleton-pulse mpc-card-skeleton-tag" />
              <div className="skeleton-pulse mpc-card-skeleton-meta" />
              <div className="skeleton-pulse mpc-card-skeleton-meta mpc-card-skeleton-meta--short" />
            </div>
            <div className="mpc-card-footer">
              <div className="mpc-card-stats">
                <div className="skeleton-pulse mpc-card-skeleton-offers" />
              </div>
              <div className="mpc-card-actions">
                <div className="mpc-action-btn mpc-action-btn--primary mpc-card-skeleton-action">
                  <div className="skeleton-pulse" />
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="mpc-list-img-wrap mpc-card-skeleton-img">
            <div className="skeleton-pulse mpc-card-skeleton-image" />
          </div>
          <div className="mpc-list-body mpc-card-skeleton-body">
            <div className="mpc-list-row-top">
              <div className="mpc-card-skeleton-title">
                <div className="skeleton-pulse" />
                <div className="skeleton-pulse" />
              </div>
              <div className="mpc-list-badges">
                <div className="skeleton-pulse mpc-card-skeleton-tag" />
                <div className="skeleton-pulse mpc-card-skeleton-tag mpc-card-skeleton-tag--short" />
              </div>
            </div>
            <div className="skeleton-pulse mpc-card-skeleton-list-price" />
            <div className="mpc-list-meta">
              <div className="skeleton-pulse mpc-card-skeleton-meta" />
              <div className="skeleton-pulse mpc-card-skeleton-meta mpc-card-skeleton-meta--short" />
              <div className="skeleton-pulse mpc-card-skeleton-tag" />
            </div>
          </div>
          <div className="mpc-list-right">
            <div className="skeleton-pulse mpc-card-skeleton-offers" />
            <div className="skeleton-pulse mpc-card-skeleton-list-action" />
          </div>
        </>
      )}
    </div>
  )
}

export function MarketplaceCardGrid({ demands, viewMode, onEdit, onDelete, isOwner, showStatus }) {
  return (
    <div className={`mpc-grid${viewMode === 'grid' ? ' mpc-grid--cols' : ''}`}>
      {demands.map((d, i) => (
        <MarketplaceCard
          key={d.id}
          demand={d}
          viewMode={viewMode}
          index={i}
          onEdit={onEdit}
          onDelete={onDelete}
          isOwner={isOwner}
          showStatus={showStatus}
        />
      ))}
    </div>
  )
}