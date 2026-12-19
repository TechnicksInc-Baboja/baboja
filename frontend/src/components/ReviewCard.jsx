import { useState } from 'react'
import { Flag, ChevronDown, ChevronUp } from 'lucide-react'
import SellerRatingWidget from './SellerRatingWidget'
import { reviewService } from '../services'

export default function ReviewCard({ review, showReport = true }) {
  const [expanded, setExpanded] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState('')
  const [reporting, setReporting] = useState(false)

  const handleReport = async (e) => {
    e.preventDefault()
    if (!reportReason.trim()) return
    setReporting(true)
    try {
      await reviewService.report(review.id, { reason: reportReason })
      setReportOpen(false)
      setReportReason('')
    } catch { /* ignore */ }
    finally { setReporting(false) }
  }

  const dateStr = review.created_at
    ? new Date(review.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : ''

  return (
    <div className="review-card">
      <div className="review-card-header">
        <div className="review-card-buyer">
          <div className="review-card-avatar">
            {(review.buyer_name ?? review.seller_name ?? '?').charAt(0).toUpperCase()}
          </div>
          <div>
            <span className="review-card-buyer-name">{review.buyer_name ?? review.seller_name}</span>
            <span className="review-card-date">{dateStr}</span>
          </div>
        </div>
        <SellerRatingWidget rating={review.rating} size={14} />
      </div>

      <h4 className="review-card-title">{review.title}</h4>
      {review.comment && <p className="review-card-comment">{review.comment}</p>}

      <button className="review-card-toggle" onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Hide details' : 'Show details'}
        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {expanded && (
        <div className="review-card-details">
          <div className="review-card-detail-row">
            <span>Honesty</span>
            <SellerRatingWidget rating={review.honesty_rating} size={12} showValue={false} />
            <span className="rcd-value">{review.honesty_rating}/5</span>
          </div>
          <div className="review-card-detail-row">
            <span>Transparency</span>
            <SellerRatingWidget rating={review.transparency_rating} size={12} showValue={false} />
            <span className="rcd-value">{review.transparency_rating}/5</span>
          </div>
          <div className="review-card-detail-row">
            <span>Communication</span>
            <SellerRatingWidget rating={review.communication_rating} size={12} showValue={false} />
            <span className="rcd-value">{review.communication_rating}/5</span>
          </div>
          <div className="review-card-detail-row">
            <span>Delivery</span>
            <SellerRatingWidget rating={review.delivery_rating} size={12} showValue={false} />
            <span className="rcd-value">{review.delivery_rating}/5</span>
          </div>
          <div className="review-card-detail-row">
            <span>Value</span>
            <SellerRatingWidget rating={review.value_rating} size={12} showValue={false} />
            <span className="rcd-value">{review.value_rating}/5</span>
          </div>
        </div>
      )}

      {showReport && !reportOpen && (
        <button className="review-card-report" onClick={() => setReportOpen(true)}>
          <Flag size={12} /> Report
        </button>
      )}

      {reportOpen && (
        <form className="review-card-report-form" onSubmit={handleReport}>
          <input
            type="text"
            placeholder="Reason for reporting..."
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            required
          />
          <div className="rcrf-actions">
            <button type="submit" disabled={reporting}>{reporting ? 'Submitting...' : 'Submit'}</button>
            <button type="button" onClick={() => { setReportOpen(false); setReportReason('') }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  )
}
