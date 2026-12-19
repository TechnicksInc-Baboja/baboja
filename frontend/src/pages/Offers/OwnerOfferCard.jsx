import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  DollarSign, Clock, MessageSquare, Eye, XCircle, Send, Star,
  CheckCircle, AlertCircle, Ban, Loader2,
} from 'lucide-react'
import { timeAgo } from '../../utils/helpers'
import { offersService } from '../../services/offersService'
import ContactFeeModal from '../../components/ContactFeeGate'
import { useContactFeeGate } from '../../components/ContactFeeGate/useContactFeeGate'

const OFFER_STATUS_STYLES = {
  pending:   { bg: '#FFFBEB', color: '#D97706', icon: AlertCircle, label: 'Pending' },
  accepted:  { bg: '#F0FDF4', color: '#16A34A', icon: CheckCircle, label: 'Accepted' },
  rejected:  { bg: '#FEF2F2', color: '#DC2626', icon: Ban,         label: 'Rejected' },
  expired:   { bg: '#F1F5F9', color: '#64748B', icon: XCircle,     label: 'Expired' },
  withdrawn: { bg: '#F1F5F9', color: '#64748B', icon: XCircle,     label: 'Withdrawn' },
}

function getInitials(p) {
  if (p.first_name && p.last_name) return (p.first_name[0] + p.last_name[0]).toUpperCase()
  if (p.business_name) return p.business_name.slice(0, 2).toUpperCase()
  if (p.email) return p.email[0].toUpperCase()
  return '?'
}

const AVATAR_COLORS = [
  'linear-gradient(135deg, #667EEA, #764BA2)',
  'linear-gradient(135deg, #F093FB, #F5576C)',
  'linear-gradient(135deg, #4FACFE, #00F2FE)',
  'linear-gradient(135deg, #43E97B, #38F9D7)',
  'linear-gradient(135deg, #FA709A, #FEE140)',
  'linear-gradient(135deg, #A18CD1, #FBC2EB)',
]

export default function OwnerOfferCard({ offer, index = 0, onWithdrawn }) {
  const nav = useNavigate()
  const contactGate = useContactFeeGate()
  const [listingImgLoaded, setListingImgLoaded] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const statusStyle = OFFER_STATUS_STYLES[offer.status] ?? OFFER_STATUS_STYLES.pending
  const StatusIcon = statusStyle.icon
  const profile = offer.seller_profile || {}
  const rating = profile.overall_rating ?? 0
  const fullStars = Math.round(rating)
  const buyerRequestTitle = offer.buyer_request_title || offer.title || 'Untitled Request'
  const buyerRequestImage = offer.buyer_request_image || null
  const isPending = offer.status === 'pending'
  const canWithdraw = isPending
  const avatarColor = AVATAR_COLORS[(profile.id || 0) % AVATAR_COLORS.length]

  const handleWithdraw = async (e) => {
    e.stopPropagation()
    if (!window.confirm('Withdraw this offer? It frees your active slot but still uses one of your three total attempts on this demand.')) return
    setWithdrawing(true)
    try {
      const res = await offersService.withdraw(offer.id)
      onWithdrawn?.(offer.id, res?.buyer_request ?? null)
    } catch (err) {
      alert(err.message ?? 'Failed to withdraw offer')
    } finally {
      setWithdrawing(false)
    }
  }

  const handleChat = (e) => {
    e.stopPropagation()
    // The backend charges the seller contact fee when a conversation is
    // created. Check access first so the charge only happens after an
    // explicit confirmation instead of silently on navigation.
    contactGate.ensureAccess(() => {
      nav('/messages', {
        state: {
          buyerRequestId: offer.buyer_request,
          demandTitle: buyerRequestTitle,
          sellerId: profile.id,
          businessName: profile.business_name,
        },
      })
    }, { offer_id: offer.id })
  }

  return (
    <>
    <motion.div
      className="oof-card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.3) }}
    >
      {/* ── Top: image + status + listing title ── */}
      <div className="oof-top">
        {buyerRequestImage && (
          <div className={`oof-img-wrap${listingImgLoaded ? ' oof-img-wrap--loaded' : ''}`}>
            <img
              src={buyerRequestImage}
              alt=""
              className="oof-img"
              onLoad={() => setListingImgLoaded(true)}
            />
            {!listingImgLoaded && <div className="skeleton-pulse oof-img-placeholder" />}
          </div>
        )}
        <div className="oof-top-left">
          <h3 className="oof-listing-title">{buyerRequestTitle}</h3>
          <div className="oof-meta-row">
            <span className="oof-meta-item"><Clock size={11} />{timeAgo(offer.created_at)}</span>
            <span className="oof-meta-item"><Send size={11} />{offer.delivery_days}d delivery</span>
          </div>
        </div>
        <span className="oof-status-badge" style={{ background: statusStyle.bg, color: statusStyle.color }}>
          <StatusIcon size={12} />
          {statusStyle.label}
        </span>
      </div>

      {/* ── Offer price ── */}
      <div className="oof-price-row">
        <DollarSign size={16} className="oof-dollar" />
        <span className="oof-price">
          {new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 2 }).format(offer.offered_price)}
        </span>
      </div>

      {/* ── Seller info ── */}
      <div className="oof-seller-row">
        <div className="oof-seller-avatar" style={!profile.avatar ? { background: avatarColor } : undefined}>
          {profile.avatar ? (
            <img src={profile.avatar} alt="" className="oof-avatar-img" />
          ) : (
            <span className="oof-avatar-initials">{getInitials(profile)}</span>
          )}
        </div>
        <div className="oof-seller-info">
          <span className="oof-seller-name">{profile.business_name || 'Your Business'}</span>
          <span className="oof-seller-rating">
            {Array.from({ length: 5 }, (_, i) => (
              <Star key={i} size={10} fill={i < fullStars ? '#F59E0B' : 'none'} color="#F59E0B" strokeWidth={1.5} />
            ))}
            <span className="oof-rating-num">{rating > 0 ? rating : '—'}</span>
            {profile.total_reviews > 0 && (
              <span className="oof-review-count">({profile.total_reviews})</span>
            )}
          </span>
        </div>
        {profile.verification_status === 'verified' && (
          <span className="oof-verified-badge"><CheckCircle size={11} /> Verified</span>
        )}
      </div>

      {/* ── Message preview ── */}
      {offer.message && (
        <p className="oof-message-preview">{offer.message}</p>
      )}

      {/* ── Actions ── */}
      <div className="oof-actions">
        <button
          className="oof-action-btn oof-action-btn--primary"
          onClick={() => nav(`/buyer-requests/${offer.buyer_request}`)}
        >
          <Eye size={14} /> View Listing
        </button>

        {canWithdraw && (
          <button className="oof-action-btn" onClick={handleWithdraw} disabled={withdrawing} title="Withdraw offer">
            {withdrawing ? <Loader2 size={14} className="of-spinner" /> : <XCircle size={14} />} Withdraw
          </button>
        )}

        <button className="oof-action-btn" onClick={handleChat}>
          <MessageSquare size={14} /> Chat
        </button>
      </div>
    </motion.div>
    <ContactFeeModal gate={contactGate} />
    </>
  )
}

export function OwnerOfferCardSkeleton() {
  return (
    <div className="oof-card oof-card--skeleton">
      <div className="oof-top">
        <div className="oof-top-left" style={{ gap: 8 }}>
          <div className="skeleton-pulse" style={{ width: '75%', height: 16 }} />
          <div className="skeleton-pulse" style={{ width: '45%', height: 12 }} />
        </div>
        <div className="skeleton-pulse" style={{ width: 80, height: 26, borderRadius: 20 }} />
      </div>
      <div className="skeleton-pulse" style={{ width: '40%', height: 28, margin: '12px 16px' }} />
      <div className="oof-seller-row">
        <div className="skeleton-pulse" style={{ width: 32, height: 32, borderRadius: '50%' }} />
        <div className="oof-seller-info" style={{ gap: 4 }}>
          <div className="skeleton-pulse" style={{ width: '50%', height: 13 }} />
          <div className="skeleton-pulse" style={{ width: '35%', height: 11 }} />
        </div>
      </div>
      <div className="oof-actions" style={{ padding: '12px 16px' }}>
        {[1,2,3].map((n) => (
          <div key={n} className="skeleton-pulse" style={{ flex: 1, height: 34, borderRadius: 8 }} />
        ))}
      </div>
    </div>
  )
}