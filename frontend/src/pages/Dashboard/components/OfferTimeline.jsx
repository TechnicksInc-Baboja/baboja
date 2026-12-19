import { useState, useEffect, useCallback } from 'react'
import { Clock, CheckCircle, XCircle, RefreshCw, AlertTriangle, DollarSign, MessageSquare, History } from 'lucide-react'
import { offersService } from '../../../services/offersService'
import { matchingService } from '../../../services/adminMatchingService'
import SellerCards from './SellerCards'
import NegotiationUI from './NegotiationUI'
import { useContactFeeGate } from '../../../components/ContactFeeGate/useContactFeeGate'
import ContactFeeModal from '../../../components/ContactFeeGate'

const OFFER_STATUS_ICONS = {
  pending: Clock,
  accepted: CheckCircle,
  rejected: XCircle,
  withdrawn: XCircle,
}

function timeAgo(dateStr) {
  if (!dateStr) return ''
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

function eventLabel(event) {
  return String(event ?? '')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

export default function OfferTimeline({ demand }) {
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [selectedSeller, setSelectedSeller] = useState(null)
  const [negotiatingOffer, setNegotiatingOffer] = useState(null)
  const [matchHistory, setMatchHistory] = useState(null)
  // Negotiating (and messaging a seller) is the buyer-side paid access gate.
  const contactGate = useContactFeeGate()

  const fetchOffers = useCallback(async () => {
    if (!demand?.id) return
    setLoading(true)
    setError(null)
    try {
      const res = await offersService.listForRequest(demand.id, { page_size: 50 })
      setOffers(Array.isArray(res?.results) ? res.results : Array.isArray(res) ? res : [])
    } catch (err) {
      setError(err.message ?? 'Failed to load offers')
    } finally {
      setLoading(false)
    }
  }, [demand?.id])

  useEffect(() => { fetchOffers() }, [fetchOffers])

  // Matching history: one status fetch per selected demand (reuse of the
  // existing matching status endpoint — no duplicate API client needed).
  useEffect(() => {
    setMatchHistory(null)
    if (!demand?.id) return
    let cancelled = false
    matchingService.getStatus(demand.id)
      .then((s) => { if (!cancelled) setMatchHistory(s) })
      .catch(() => { /* history is optional — silent fallback */ })
    return () => { cancelled = true }
  }, [demand?.id])

  const handleAccept = async (offerId) => {
    try {
      await offersService.accept(offerId)
      fetchOffers()
    } catch (err) {
      alert(err.message ?? 'Failed to accept offer')
    }
  }

  const handleNegotiate = (offer) => {
    if (negotiatingOffer?.id === offer.id) {
      setNegotiatingOffer(null)
      return
    }
    contactGate.ensureAccess(
      () => setNegotiatingOffer(offer),
      { offer_id: offer.id },
    )
  }

  const handleReject = async (offerId) => {
    try {
      await offersService.reject(offerId)
      fetchOffers()
    } catch (err) {
      alert(err.message ?? 'Failed to reject offer')
    }
  }

  if (!demand) {
    return (
      <div className="ot-card">
        <h3 className="ot-title">Offers Timeline</h3>
        <div className="ot-empty">
          <Clock size={32} strokeWidth={1.5} color="#D1D5DB" />
          <p>Select a demand to view offers</p>
        </div>
      </div>
    )
  }

  return (
    <div className="ot-card">
      <div className="ot-header">
        <h3 className="ot-title">Offers for "{demand.title}"</h3>
        <button className="ot-refresh-btn" onClick={fetchOffers} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'ot-spin' : ''} />
        </button>
      </div>

      {error && (
        <div className="ot-error">
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      {loading && offers.length === 0 && (
        <div className="ot-loading">
          <RefreshCw size={16} className="ot-spin" />
          <span>Loading offers…</span>
        </div>
      )}

      {!loading && offers.length === 0 && !error && (
        <div className="ot-empty">
          <DollarSign size={28} strokeWidth={1.5} color="#D1D5DB" />
          <p>No offers yet for this demand</p>
        </div>
      )}

      <div className="ot-list">
        {offers.map((offer) => {
          const StatusIcon = OFFER_STATUS_ICONS[offer.status] ?? Clock
          const seller = offer.seller_profile || offer.seller
          // API field is `offered_price`; reading `price` rendered ₦NaN.
          const price = offer.offered_price == null || offer.offered_price === ''
            ? NaN
            : Number(offer.offered_price)
          return (
            <div key={offer.id} className="ot-item">
              <div className="ot-item-header">
                <div className="ot-seller-info" onClick={() => setSelectedSeller(selectedSeller?.id === seller?.id ? null : seller)}>
                  <div className="ot-seller-avatar">
                    {seller?.business_name?.[0] ?? 'S'}
                  </div>
                  <div>
                    <div className="ot-seller-name">{seller?.business_name ?? offer.seller ?? 'Seller'}</div>
                    <div className="ot-price">
                      ₦{Number.isFinite(price) ? price.toLocaleString() : '—'}
                    </div>
                  </div>
                </div>
                <StatusIcon size={16} color={offer.status === 'accepted' ? '#10b981' : offer.status === 'rejected' ? '#DC2626' : '#9CA3AF'} />
              </div>

              {offer.message && <p className="ot-message">{offer.message}</p>}

              <div className="ot-meta">
                <span className="ot-delivery">{offer.delivery_days ?? '—'} days delivery</span>
                {offer.created_at && <span className="ot-time">{timeAgo(offer.created_at)}</span>}
              </div>

              {offer.status === 'pending' && (
                <div className="ot-actions">
                  <button className="ot-accept-btn" onClick={() => handleAccept(offer.id)}>
                    <CheckCircle size={14} /> Accept
                  </button>
                  <button className="ot-reject-btn" onClick={() => handleReject(offer.id)}>
                    <XCircle size={14} /> Reject
                  </button>
                  <button className="ot-negotiate-btn" onClick={() => handleNegotiate(offer)}>
                    <MessageSquare size={14} /> Negotiate
                  </button>
                </div>
              )}

              {negotiatingOffer?.id === offer.id && (
                <NegotiationUI
                  demand={demand}
                  offer={offer}
                  onClose={() => setNegotiatingOffer(null)}
                />
              )}
            </div>
          )
        })}
      </div>

      {selectedSeller && (
        <SellerCards seller={selectedSeller} onClose={() => setSelectedSeller(null)} />
      )}

      <ContactFeeModal gate={contactGate} />

      {Array.isArray(matchHistory?.history) && matchHistory.history.length > 0 && (
        <div className="ot-history">
          <div className="ot-history-header">
            <History size={14} />
            <span>Matching History</span>
            {typeof matchHistory.sellers_scored === 'number' && matchHistory.sellers_scored > 0 && (
              <span className="ot-history-count">
                {matchHistory.sellers_scored} matched supplier{matchHistory.sellers_scored !== 1 ? 's' : ''}
              </span>
            )}
          </div>
          <ul className="ot-history-list">
            {matchHistory.history.map((h, i) => (
              <li key={i} className="ot-history-event">
                <span className="ot-history-event-label">{eventLabel(h.event)}</span>
                {h.detail && <span className="ot-history-detail">{h.detail}</span>}
                {h.created_at && <span className="ot-history-time">{timeAgo(h.created_at)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
