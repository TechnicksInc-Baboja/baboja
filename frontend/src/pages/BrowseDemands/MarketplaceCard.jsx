import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { MapPin, Clock, MessageSquare, Heart, Send, Star, MessageCircle } from 'lucide-react'
import { formatCurrency, timeAgo } from '../../utils/helpers'
import { CATEGORY_STYLES } from '../../utils/constants'
import { useApp } from '../../context/AppContext'
import MatchScoreBadge from './MatchScoreBadge'

const URGENCY_STYLES = {
  urgent: { bg: '#FEF2F2', color: '#DC2626', label: 'Urgent' },
  high:   { bg: '#FFF7ED', color: '#EA580C', label: 'High' },
  medium: { bg: '#FFFBEB', color: '#D97706', label: 'Medium' },
  low:    { bg: '#F0FDF4', color: '#16A34A', label: 'Low' },
}

const PLACEHOLDER_GRADIENTS = [
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
  'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
  'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
]

const STAR_COLOR = '#F59E0B'

export default function MarketplaceCard({ demand, matchScore, estimated, onSelect, onSave, onMessage, isSaved, index = 0, viewMode = 'list' }) {
  const nav = useNavigate()
  const { isAuthenticated, isSeller } = useApp()
  const urgency = URGENCY_STYLES[demand.urgency] ?? null
  const catStyle = CATEGORY_STYLES[demand.category_name]
  const img = demand.images?.[0]?.image
  const gradient = PLACEHOLDER_GRADIENTS[(demand.id ?? index) % PLACEHOLDER_GRADIENTS.length]
  const isGrid = viewMode === 'grid'

  const buyerRating = Number(demand.buyer_rating ?? demand.buyer?.rating ?? NaN)
  const hasRating = Number.isFinite(buyerRating)
  const fullStars = hasRating ? Math.round(buyerRating) : 0
  const stars = Array.from({ length: 5 }, (_, i) => i < fullStars)
  const buyerName = demand.buyer_name ?? demand.buyer?.name ?? demand.buyer ?? ''
  const offerCount = demand.offer_count ?? demand.offers_count ?? 0
  const offerPath = `/offers/create?buyer_request=${demand.id}`

  const handleOffer = (e) => {
    e.stopPropagation()
    if (!isAuthenticated) {
      nav('/login', { state: { from: offerPath } })
      return
    }
    nav(offerPath)
  }

  const sharedProps = {
    layout: true,
    layoutId: `mc-card-${demand.id}`,
    className: isGrid ? 'mc-card mc-card--grid' : 'mc-card mc-card--list',
    onClick: () => onSelect?.(demand),
    initial: { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.35, ease: 'easeInOut', delay: index * 0.03 },
    whileHover: isGrid ? { y: -6 } : { y: -2 },
  }

  const handleMessage = (e) => {
    e.stopPropagation()
    // The page owns the contact-access gate, so it can show the ₦500 / 3-day
    // confirmation before starting the conversation.
    if (onMessage) {
      onMessage(demand)
      return
    }
    nav('/messages', { state: { buyerRequestId: demand.id, demandTitle: demand.title, demandImage: demand.images?.[0]?.image ?? '' } })
  }

  return (
    <motion.div {...sharedProps}>
      <motion.div
        layout
        layoutId={`mc-img-${demand.id}`}
        className={isGrid ? 'mc-img-wrap mc-img-wrap--grid' : 'mc-img-wrap mc-img-wrap--list'}
      >
        {img ? (
          <img src={img} alt="" className="mc-img" />
        ) : (
          <div className="mc-img-placeholder" style={{ background: gradient }} />
        )}
        {urgency && (
          <span className="mc-urgency" style={{ background: urgency.bg, color: urgency.color }}>
            {urgency.label}
          </span>
        )}
      </motion.div>

      <motion.div layout layoutId={`mc-body-${demand.id}`} className="mc-body">
        {isGrid ? (
          <>
            <div className="mc-title">{demand.title}</div>
            {hasRating && (
              <div className="mc-rating-row">
                {stars.map((filled, i) => (
                  <Star key={i} size={12} fill={filled ? STAR_COLOR : 'none'} color={STAR_COLOR} strokeWidth={1.5} />
                ))}
                <span className="mc-rating-num">{buyerRating}</span>
              </div>
            )}
            <div className="mc-price">{formatCurrency(demand.budget, { decimals: 2 })}</div>
            <div className="mc-location-row">
              <MapPin size={11} strokeWidth={1.8} /> {demand.location || '—'}
            </div>
            {buyerName && <div className="mc-seller-name">{buyerName}</div>}
            <div className="mc-grid-footer">
              <MatchScoreBadge score={matchScore ?? 50} estimated={estimated} />
              <div className="mc-grid-actions">
                <button
                  className="mc-action-btn mc-action-btn--icon"
                  title="Save"
                  onClick={(e) => { e.stopPropagation(); onSave?.(demand.id) }}
                >
                  <Heart size={14} strokeWidth={1.8} fill={isSaved ? '#DC2626' : 'none'} color={isSaved ? '#DC2626' : '#94a3b8'} />
                </button>
                {isSeller && (
                  <button
                    className="mc-action-btn mc-action-btn--icon"
                    title="Message buyer"
                    onClick={handleMessage}
                  >
                    <MessageCircle size={14} strokeWidth={1.8} color="#6366f1" />
                  </button>
                )}
                {(isSeller || !isAuthenticated) && (
                  <button
                    className="mc-action-btn mc-action-btn--primary"
                    onClick={handleOffer}
                  >
                    <Send size={13} strokeWidth={2} /> {isAuthenticated ? 'Offer' : 'Sign in to Offer'}
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mc-row-top">
              <div className="mc-title">{demand.title}</div>
              <div className="mc-price">{formatCurrency(demand.budget, { decimals: 2 })}</div>
              {catStyle && (
                <span className="mc-cat" style={{ background: catStyle.bg, color: catStyle.color }}>
                  {demand.category_name}
                </span>
              )}
            </div>
            <div className="mc-meta">
              <span className="mc-meta-item"><MapPin size={12} /> {demand.location || '—'}</span>
              <span className="mc-meta-item"><Clock size={12} /> {timeAgo(demand.created_at)}</span>
              <span className="mc-meta-item"><MessageSquare size={12} /> {offerCount} offers</span>
            </div>
            <div className="mc-footer">
              <MatchScoreBadge score={matchScore ?? 50} estimated={estimated} />
              <div className="mc-actions">
                <button
                  className="mc-action-btn"
                  title="Save demand"
                  onClick={(e) => { e.stopPropagation(); onSave?.(demand.id) }}
                >
                  <Heart size={14} strokeWidth={1.8} fill={isSaved ? '#DC2626' : 'none'} color={isSaved ? '#DC2626' : '#94a3b8'} />
                </button>
                {isSeller && (
                  <button
                    className="mc-action-btn mc-action-btn--chat"
                    title="Message buyer"
                    onClick={handleMessage}
                  >
                    <MessageCircle size={14} strokeWidth={2} /> Message
                  </button>
                )}
                {(isSeller || !isAuthenticated) && (
                  <button
                    className="mc-action-btn mc-action-btn--primary"
                    onClick={handleOffer}
                  >
                    <Send size={14} strokeWidth={2} /> {isAuthenticated ? 'Offer' : 'Sign in to Offer'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  )
}
