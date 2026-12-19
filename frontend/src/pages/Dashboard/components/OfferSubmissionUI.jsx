import { useState } from 'react'
import { X, Send, DollarSign, Clock } from 'lucide-react'
import { offersService } from '../../../services/offersService'

export default function OfferSubmissionUI({ demand, onClose, onSuccess }) {
  const [price, setPrice] = useState('')
  const [deliveryDays, setDeliveryDays] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!price || parseFloat(price) <= 0) {
      setError('Please enter a valid price')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await offersService.create(demand.id, {
        offered_price: parseFloat(price).toFixed(2),
        delivery_days: deliveryDays ? parseInt(deliveryDays) : undefined,
        message: message.trim() || undefined,
      })
      onSuccess?.()
    } catch (err) {
      setError(err.message ?? 'Failed to submit offer')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="os-overlay" onClick={onClose}>
      <div className="os-modal" onClick={(e) => e.stopPropagation()}>
        <div className="os-header">
          <h4>Submit Offer</h4>
          <button className="os-close-btn" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="os-demand-preview">
          <strong>{demand.title}</strong>
          {demand.budget_max && <span>Budget: up to ₦{parseFloat(demand.budget_max).toLocaleString()}</span>}
        </div>

        <form className="os-form" onSubmit={handleSubmit}>
          <div className="os-field">
            <label htmlFor="os-price"><DollarSign size={14} /> Your Price</label>
            <div className="os-price-input">
              <span className="os-currency">₦</span>
              <input
                id="os-price"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
          </div>

          <div className="os-field">
            <label htmlFor="os-delivery-days"><Clock size={14} /> Delivery Days</label>
            <input
              id="os-delivery-days"
              type="number"
              min="1"
              placeholder="e.g. 7"
              value={deliveryDays}
              onChange={(e) => setDeliveryDays(e.target.value)}
            />
          </div>

          <div className="os-field">
            <label htmlFor="os-message">Message to Buyer</label>
            <textarea
              id="os-message"
              placeholder="Describe your offer…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
            />
          </div>

          {error && <div className="os-error">{error}</div>}

          <div className="os-actions">
            <button type="button" className="os-cancel-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="os-submit-btn" disabled={submitting}>
              <Send size={14} />
              {submitting ? 'Submitting…' : 'Submit Offer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
