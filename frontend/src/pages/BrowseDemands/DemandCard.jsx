import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { MapPin, Clock, MessageSquare, Heart, Send } from 'lucide-react'
import { formatCurrency, timeAgo } from '../../utils/helpers'
import { CATEGORY_STYLES } from '../../utils/constants'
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

export default function DemandCard({ demand, matchScore, onSelect, onSave, isSaved, index = 0 }) {
  const nav = useNavigate()
  const urgency = URGENCY_STYLES[demand.urgency] ?? null
  const catStyle = CATEGORY_STYLES[demand.category_name]
  const img = demand.images?.[0]?.image
  const gradient = PLACEHOLDER_GRADIENTS[(demand.id ?? index) % PLACEHOLDER_GRADIENTS.length]

  return (
    <motion.div
      className="bd-card"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.04 }}
      whileHover={{ y: -3, boxShadow: '0 12px 28px rgba(108,99,255,.18)' }}
      onClick={() => onSelect?.(demand)}
    >
      <div className="bd-card-inner">
        <div className="bd-card-header">
          {img ? (
            <div className="bd-card-img-wrap">
              <img src={img} alt="" className="bd-card-img" />
            </div>
          ) : (
            <div className="bd-card-img-wrap" style={{ background: gradient }} />
          )}
          <div className="bd-card-info">
            <div className="bd-card-info-top">
              <h3 className="bd-card-title">{demand.title}</h3>
              {urgency && (
                <span className="bd-card-urgency" style={{ background: urgency.bg, color: urgency.color }}>
                  {urgency.label}
                </span>
              )}
            </div>
            <div className="bd-card-price">{formatCurrency(demand.budget, { decimals: 2 })}</div>
            {catStyle && (
              <span className="bd-card-cat" style={{ background: catStyle.bg, color: catStyle.color }}>
                {demand.category_name}
              </span>
            )}
          </div>
        </div>

        <div className="bd-card-meta">
          <span className="bd-meta-item"><MapPin size={12} /> {demand.location || '—'}</span>
          <span className="bd-meta-item"><Clock size={12} /> {timeAgo(demand.created_at)}</span>
          <span className="bd-meta-item"><MessageSquare size={12} /> {demand.offers_count ?? 0} offers</span>
        </div>

        <div className="bd-card-footer">
          <MatchScoreBadge score={matchScore ?? 50} />
          <div className="bd-card-actions">
            <button
              className="bd-action-btn"
              title="Save demand"
              onClick={(e) => { e.stopPropagation(); onSave?.(demand.id) }}
            >
              <Heart size={14} strokeWidth={1.8} fill={isSaved ? '#DC2626' : 'none'} color={isSaved ? '#DC2626' : '#94a3b8'} />
            </button>
            <button
              className="bd-action-btn bd-action-btn--primary"
              onClick={(e) => { e.stopPropagation(); nav(`/offers/create?buyer_request=${demand.id}`) }}
            >
              <Send size={14} strokeWidth={2} /> Offer
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
