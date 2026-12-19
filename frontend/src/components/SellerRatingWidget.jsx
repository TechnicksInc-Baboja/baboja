import { Star } from 'lucide-react'

export default function SellerRatingWidget({ rating, size = 16, showValue = true, maxStars = 5 }) {
  const stars = Math.round(rating ?? 0)
  return (
    <span className="srw" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
      {Array.from({ length: maxStars }, (_, i) => (
        <Star
          key={i}
          size={size}
          strokeWidth={1.5}
          fill={i < stars ? 'var(--amber)' : 'none'}
          color={i < stars ? 'var(--amber)' : 'var(--gray-300)'}
        />
      ))}
      {showValue && rating != null && (
        <span className="srw-value" style={{ marginLeft: 3, fontWeight: 600, fontSize: size * 0.875, color: 'var(--secondary)' }}>
          {typeof rating === 'number' ? rating.toFixed(1) : rating}
        </span>
      )}
    </span>
  )
}
