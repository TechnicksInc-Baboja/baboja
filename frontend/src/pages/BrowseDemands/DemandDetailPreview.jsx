import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  X, MapPin, Package, Send, Heart, CalendarClock, Truck, Tag, Clock, MessageCircle,
} from 'lucide-react'
import { formatCurrency, timeAgo } from '../../utils/helpers'
import MatchScoreBadge from './MatchScoreBadge'
import { useApp } from '../../context/AppContext'

const URGENCY_LABELS = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

function formatDeadline(value) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(date)
}

/**
 * Demand details rendered inside the shared right panel.
 *
 * The page publishes this component through `useRightPanel().setPanelContent`,
 * so clicking a demand card replaces the Categories column instead of opening a
 * second, nested column inside the demand list.
 */
export default function DemandDetailPreview({
  demand, matchScore, estimated, onClose, onSave, onMessage, isSaved,
}) {
  const nav = useNavigate()
  const { isAuthenticated, isSeller } = useApp()
  const [avatarFailed, setAvatarFailed] = useState(false)

  if (!demand) return null

  const buyerName = demand.buyer_name || 'Buyer'
  const buyerAvatar = demand.buyer_avatar || ''
  const offerCount = demand.offer_count ?? demand.offers_count ?? 0
  const urgency = URGENCY_LABELS[demand.urgency] || null
  const quantity = demand.quantity == null
    ? '—'
    : `${demand.quantity}${demand.unit_of_measurement ? ` ${demand.unit_of_measurement}` : ''}`
  const deadline = formatDeadline(demand.delivery_deadline)
  const destination = demand.delivery_destination || demand.location

  const handleOffer = () => {
    const offerPath = `/offers/create?buyer_request=${demand.id}`
    if (!isAuthenticated) {
      nav('/login', { state: { from: offerPath } })
      onClose?.()
      return
    }
    nav(offerPath)
    onClose?.()
  }

  const handleMessage = () => {
    // The page owns the contact-access gate, so it can show the ₦500 / 3-day
    // confirmation before starting the conversation.
    if (onMessage) {
      onMessage(demand)
      return
    }
    nav('/messages', {
      state: {
        buyerRequestId: demand.id,
        demandTitle: demand.title,
        demandImage: demand.images?.[0]?.image ?? '',
      },
    })
    onClose?.()
  }

  return (
    <motion.aside
      className="bd-preview"
      aria-label="Demand details"
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22 }}
    >
      <div className="bd-preview-header">
        <h3 className="bd-preview-title">{demand.title}</h3>
        <button
          type="button"
          className="bd-preview-close"
          onClick={onClose}
          aria-label="Close demand details"
        >
          <X size={18} />
        </button>
      </div>

      <div className="bd-preview-body">
        <div className="bd-preview-budget">{formatCurrency(demand.budget, { decimals: 2 })}</div>
        <MatchScoreBadge score={matchScore ?? 50} estimated={estimated} />

        <div className="bd-preview-meta">
          {urgency ? (
            <span className={`bd-preview-pill bd-preview-pill--${demand.urgency}`}>{urgency}</span>
          ) : null}
          <span className="bd-preview-meta-item">
            <Clock size={11} strokeWidth={1.8} />
            {demand.created_at ? timeAgo(demand.created_at) : 'Posted recently'}
          </span>
          <span className="bd-preview-meta-item">
            <Tag size={11} strokeWidth={1.8} />
            {offerCount} offer{offerCount !== 1 ? 's' : ''}
          </span>
        </div>

        <div className="bd-preview-section">
          <h4>Description</h4>
          <p>{demand.description || 'No description provided.'}</p>
        </div>

        <div className="bd-preview-details">
          <div className="bd-preview-detail">
            <Package size={14} strokeWidth={1.8} />
            <span><strong>Qty:</strong> {quantity}</span>
          </div>
          <div className="bd-preview-detail">
            <MapPin size={14} strokeWidth={1.8} />
            <span><strong>Location:</strong> {demand.location || '—'}</span>
          </div>
          <div className="bd-preview-detail">
            <Tag size={14} strokeWidth={1.8} />
            <span><strong>Category:</strong> {demand.category_name || '—'}</span>
          </div>
          {deadline ? (
            <div className="bd-preview-detail">
              <CalendarClock size={14} strokeWidth={1.8} />
              <span><strong>Delivery deadline:</strong> {deadline}</span>
            </div>
          ) : null}
          {destination ? (
            <div className="bd-preview-detail">
              <Truck size={14} strokeWidth={1.8} />
              <span><strong>Delivery to:</strong> {destination}</span>
            </div>
          ) : null}
          {demand.allows_partial_fulfilment != null ? (
            <div className="bd-preview-detail">
              <span>
                <strong>Partial fulfilment:</strong>{' '}
                {demand.allows_partial_fulfilment ? 'Allowed' : 'Not allowed'}
              </span>
            </div>
          ) : null}
        </div>

        {demand.images?.length > 0 && (
          <div className="bd-preview-section">
            <h4>Attachments</h4>
            <div className="bd-preview-images">
              {demand.images.map((img, i) => (
                <img key={img.id ?? i} src={img.image} alt={img.alt_text || ''} className="bd-preview-img" />
              ))}
            </div>
          </div>
        )}

        <div className="bd-preview-buyer">
          <div className="bd-preview-buyer-avatar" style={{ background: buyerAvatar && !avatarFailed ? 'transparent' : undefined }}>
            {buyerAvatar && !avatarFailed ? (
              <img
                src={buyerAvatar}
                alt=""
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              buyerName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="bd-preview-buyer-info">
            <span className="bd-preview-buyer-name">{buyerName}</span>
          </div>
        </div>
      </div>

      <div className="bd-preview-footer">
        {(isSeller || !isAuthenticated) && (
          <button className="bd-preview-btn bd-preview-btn--primary" onClick={handleOffer}>
            <Send size={14} strokeWidth={2} /> {isAuthenticated ? 'Submit Offer' : 'Sign in to Offer'}
          </button>
        )}
        {isSeller && (
          <button className="bd-preview-btn bd-preview-btn--outline" onClick={handleMessage}>
            <MessageCircle size={14} strokeWidth={2} /> Message
          </button>
        )}
        <button
          type="button"
          className="bd-preview-btn bd-preview-btn--icon"
          onClick={() => onSave?.(demand.id)}
          aria-label={isSaved ? 'Remove from saved demands' : 'Save demand'}
          aria-pressed={isSaved}
        >
          <Heart size={14} strokeWidth={1.8} fill={isSaved ? '#DC2626' : 'none'} color="#DC2626" />
        </button>
      </div>
    </motion.aside>
  )
}
