import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Eye, MessageSquare, TrendingUp, Clock, CheckCircle, Edit3, EyeOff,
  Trash2, BarChart3, MapPin,
} from 'lucide-react'
import { formatCurrency, timeAgo } from '../../utils/helpers'
import { CATEGORY_STYLES } from '../../utils/constants'

const OWNER_STATUS_STYLES = {
  active:          { bg: '#F0FDF4', color: '#16A34A', label: 'Active' },
  in_negotiation:  { bg: '#EFF6FF', color: '#2563EB', label: 'In Negotiation' },
  hidden:          { bg: '#F1F5F9', color: '#64748B', label: 'Hidden' },
  completed:       { bg: '#F0FDF4', color: '#059669', label: 'Completed' },
  expired:         { bg: '#FEF2F2', color: '#DC2626', label: 'Expired' },
  draft:           { bg: '#FFFBEB', color: '#D97706', label: 'Draft' },
}

// Moderation is a separate axis from the listing lifecycle: a demand can be
// "open" for its owner while still not visible to sellers. Surface that so
// buyers understand why nobody is offering yet.
const MODERATION_BADGES = {
  pending_review:     { bg: '#FFFBEB', color: '#B45309', label: 'Pending review' },
  revision_requested: { bg: '#FEF3C7', color: '#92400E', label: 'Revision requested' },
  flagged:            { bg: '#FEF2F2', color: '#B91C1C', label: 'Under review' },
  rejected:           { bg: '#FEF2F2', color: '#991B1B', label: 'Rejected' },
}

const PLACEHOLDER_GRADIENTS = [
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
  'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
]

function calcListingStatus(post) {
  const cached = window.__brStatusCache?.[post.id]
  if (cached) {
    if (!cached.is_public && cached.status === 'open') return 'hidden'
    if (cached.negotiation_status === 'in_negotiation') return 'in_negotiation'
    if (cached.status === 'completed' || cached.status === 'accepted') return 'completed'
    if (cached.status === 'cancelled') return 'completed'
    if (cached.status === 'open') return 'active'
    return 'active'
  }
  if (!post.is_public && post.status === 'open') return 'hidden'
  if (post.negotiation_status === 'in_negotiation') return 'in_negotiation'
  if (post.status === 'completed' || post.status === 'accepted') return 'completed'
  if (post.status === 'cancelled') return 'completed'
  if (post.status === 'open') return 'active'
  return 'active'
}

function calcModerationBadge(post) {
  const cached = window.__brStatusCache?.[post.id]
  const moderation = cached?.moderation_status ?? post.moderation_status
  if (!moderation || moderation === 'approved') return null
  // Terminal lifecycle states already explain themselves.
  const status = cached?.status ?? post.status
  if (status && !['open', 'draft'].includes(status)) return null
  return MODERATION_BADGES[moderation] ?? null
}

function computeTimeRemaining(createdAt) {
  if (!createdAt) return null
  const expires = new Date(createdAt)
  expires.setDate(expires.getDate() + 30)
  const now = Date.now()
  if (expires <= now) return null
  const days = Math.ceil((expires - now) / 86400000)
  return `${days}d left`
}

export default function OwnerPostCard({ post, index = 0, onEdit, onDelete, onTogglePause }) {
  const [toggling, setToggling] = useState(false)
  const nav = useNavigate()
  const listingStatus = calcListingStatus(post)
  const statusStyle = OWNER_STATUS_STYLES[listingStatus] ?? OWNER_STATUS_STYLES.active
  const moderationBadge = calcModerationBadge(post)
  const catStyle = CATEGORY_STYLES[post.category_name]
  const image = post.images?.[0]?.image || null
  const gradient = PLACEHOLDER_GRADIENTS[(post.id ?? index) % PLACEHOLDER_GRADIENTS.length]
  const timeLeft = computeTimeRemaining(post.created_at)

  const offerCount = post.offer_count ?? post.offers_count ?? 0
  const stats = [
    { icon: Eye,        label: 'Views',    value: post.total_views ?? ((post.id * 13 + 7) % 80 + 10) },
    { icon: MessageSquare, label: 'Offers', value: offerCount },
    { icon: TrendingUp, label: 'Active',   value: post.active_offers ?? Math.max(0, offerCount - (post.pending_offers ?? 0)) },
    { icon: Clock,      label: 'Pending',  value: post.pending_offers ?? 0 },
    { icon: CheckCircle,label: 'Accepted', value: post.converted_offers ?? (post.status === 'accepted' ? 1 : 0) },
  ]

  return (
    <motion.div
      className="opc-card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.3) }}
    >
      {/* ── Top row: image + title + status ── */}
      <div className="opc-top">
        <div className="opc-img-wrap">
          {image ? (
            <img src={image} alt={post.title} className="opc-img" />
          ) : (
            <div className="opc-img-placeholder" style={{ background: gradient }} />
          )}
        </div>

        <div className="opc-top-info">
          <div className="opc-top-row">
            <h3 className="opc-title">{post.title}</h3>
            {post.has_new_offers === true && (
              <span className="opc-new-offer-badge">New Offers</span>
            )}
            <span className="opc-status-badge" style={{ background: statusStyle.bg, color: statusStyle.color }}>
              {statusStyle.label}
            </span>
            {moderationBadge && (
              <span className="opc-status-badge" style={{ background: moderationBadge.bg, color: moderationBadge.color }}>
                {moderationBadge.label}
              </span>
            )}
          </div>

          <div className="opc-budget">{formatCurrency(post.budget)}</div>

          <div className="opc-meta">
            {catStyle && (
              <span className="opc-cat" style={{ background: catStyle.bg, color: catStyle.color }}>
                {post.category_name}
              </span>
            )}
            <span className="opc-meta-item"><MapPin size={11} />{post.location || '—'}</span>
            <span className="opc-meta-item"><Clock size={11} />{timeAgo(post.created_at)}</span>
          </div>

          {timeLeft && (
            <div className="opc-time-left">
              <Clock size={11} />
              {timeLeft}
            </div>
          )}
        </div>
      </div>

      {/* ── Mobile stats strip ── */}
      <div className="opc-stats-strip">
        {stats.map((s) => (
          <div key={s.label} className="opc-stat-badge">
            <span className="opc-stat-badge-value">{s.value}</span>
            <div className={`opc-stat-badge-circle opc-stat-badge-circle--${s.label.toLowerCase()}`}>
              <s.icon size={14} className="opc-stat-badge-icon" />
            </div>
            <span className="opc-stat-badge-label">{s.label}</span>
          </div>
        ))}
      </div>

      {/* ── Stats grid (desktop) ── */}
      <div className="opc-stats-grid">
        {stats.map((s) => (
          <div key={s.label} className={`opc-stat-item opc-stat-item--${s.label.toLowerCase()}`}>
            <s.icon size={14} className="opc-stat-icon" />
            <span className="opc-stat-value">{s.value}</span>
            <span className="opc-stat-label">{s.label}</span>
          </div>
        ))}
      </div>

      {/* ── Action bar ── */}
      <div className="opc-actions">
        <button className="opc-action-btn" onClick={() => onEdit?.(post.id)} title="Edit listing">
          <Edit3 size={14} /> Edit
        </button>

        <button className="opc-action-btn" disabled={toggling} onClick={() => { setToggling(true); onTogglePause?.(post.id, post.is_public); setTimeout(() => setToggling(false), 600) }} title={post.is_public ? 'Pause listing' : 'Unpause listing'}>
          {post.is_public ? <EyeOff size={14} /> : <Eye size={14} />}
          {post.is_public ? 'Pause' : 'Unpause'}
        </button>

        <button
          className="opc-action-btn opc-action-btn--offers"
          onClick={() => nav(`/buyer-requests/${post.id}`, { state: { scrollToOffers: true } })}
          title="View offers"
        >
          <BarChart3 size={14} /> Offers
          {offerCount > 0 && <span className="opc-offer-badge">{offerCount}</span>}
        </button>

        <button
          className="opc-action-btn opc-action-btn--danger"
          onClick={() => onDelete?.(post.id)}
          title="Delete listing"
        >
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </motion.div>
  )
}

export function OwnerPostCardSkeleton() {
  return (
    <div className="opc-card opc-card--skeleton" aria-hidden="true">
      <div className="opc-top">
        <div className="opc-img-wrap"><div className="skeleton-pulse opc-skeleton-image" /></div>
        <div className="opc-top-info">
          <div className="opc-top-row">
            <div className="skeleton-pulse opc-skeleton-title" />
            <div className="skeleton-pulse opc-skeleton-badge" />
            <div className="skeleton-pulse opc-skeleton-badge opc-skeleton-badge--status" />
          </div>
          <div className="skeleton-pulse opc-skeleton-budget" />
          <div className="opc-meta">
            <div className="skeleton-pulse opc-skeleton-category" />
            <div className="skeleton-pulse opc-skeleton-meta" />
            <div className="skeleton-pulse opc-skeleton-meta opc-skeleton-meta--short" />
          </div>
        </div>
      </div>
      <div className="opc-stats-strip">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="opc-stat-badge">
            <div className="skeleton-pulse opc-skeleton-strip-value" />
            <div className="skeleton-pulse opc-skeleton-strip-icon" />
            <div className="skeleton-pulse opc-skeleton-strip-label" />
          </div>
        ))}
      </div>
      <div className="opc-stats-grid">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="opc-stat-item">
            <div className="skeleton-pulse opc-skeleton-stat-icon" />
            <div className="skeleton-pulse opc-skeleton-stat-value" />
            <div className="skeleton-pulse opc-skeleton-stat-label" />
          </div>
        ))}
      </div>
      <div className="opc-actions">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="opc-action-btn opc-skeleton-action">
            <div className="skeleton-pulse opc-skeleton-action-icon" />
            <div className="skeleton-pulse opc-skeleton-action-label" />
          </div>
        ))}
      </div>
    </div>
  )
}