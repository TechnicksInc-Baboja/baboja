import { useState } from 'react'
import { Star, X } from 'lucide-react'
import { reviewService } from '../services'

const RATING_LABELS = ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent']
const FIELDS = [
  { key: 'rating', label: 'Overall Rating' },
  { key: 'honesty_rating', label: 'Honesty' },
  { key: 'transparency_rating', label: 'Transparency' },
  { key: 'communication_rating', label: 'Communication' },
  { key: 'delivery_rating', label: 'Delivery' },
  { key: 'value_rating', label: 'Value' },
]

export default function ReviewForm({ orderId, targetEmail, onClose, onSubmit, targetType = 'seller' }) {
  const isBuyerReview = targetType === 'buyer'
  const [ratings, setRatings] = useState({})
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const setRating = (key, val) => setRatings((prev) => ({ ...prev, [key]: val }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    const missing = FIELDS.filter((f) => !ratings[f.key])
    if (missing.length > 0) {
      setError(`Please rate all categories.`)
      return
    }
    if (!title.trim()) {
      setError('Please provide a review title.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const payload = {
        order: orderId,
        ...ratings,
        title: title.trim(),
        comment: comment.trim(),
      }
      if (isBuyerReview) {
        await reviewService.createBuyerReview(payload)
      } else {
        await reviewService.create(payload)
      }
      onSubmit?.()
      onClose?.()
    } catch (err) {
      setError(err.message ?? 'Failed to submit review.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="review-form-overlay" onClick={onClose}>
      <div className="review-form-modal" onClick={(e) => e.stopPropagation()}>
        <div className="review-form-header">
          <h3>{isBuyerReview ? 'Review Buyer' : 'Review Seller'}</h3>
          <button className="rff-close" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="review-form-notice">You can only submit one review per order.</div>

        {targetEmail && <p className="review-form-seller">Reviewing: {targetEmail}</p>}

        <form onSubmit={handleSubmit}>
          {FIELDS.map(({ key, label }) => (
            <div key={key} className="review-form-field">
              <label>{label}</label>
              <div className="rff-stars">
                {[1, 2, 3, 4, 5].map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`rff-star-btn${(ratings[key] ?? 0) >= val ? ' rff-star-btn--active' : ''}`}
                    onClick={() => setRating(key, val)}
                    title={RATING_LABELS[val - 1]}
                  >
                    <Star
                      size={22}
                      strokeWidth={1.5}
                      fill={(ratings[key] ?? 0) >= val ? 'var(--amber)' : 'none'}
                      color={(ratings[key] ?? 0) >= val ? 'var(--amber)' : 'var(--gray-300)'}
                    />
                  </button>
                ))}
                {ratings[key] && <span className="rff-label">{RATING_LABELS[ratings[key] - 1]}</span>}
              </div>
            </div>
          ))}

          <div className="review-form-field">
            <label>Review Title *</label>
            <input
              type="text"
              placeholder="Summarise your experience"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
            />
          </div>

          <div className="review-form-field">
            <label>Review Comment</label>
            <textarea
              placeholder="Share details about your experience..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              maxLength={2000}
            />
          </div>

          {error && <p className="review-form-error">{error}</p>}

          <button type="submit" className="review-form-submit" disabled={saving}>
            {saving ? 'Submitting...' : 'Submit Review'}
          </button>
        </form>
      </div>
    </div>
  )
}
