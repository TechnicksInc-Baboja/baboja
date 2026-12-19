import { useState, useEffect } from 'react'
import { FileText, ChevronRight, RefreshCw, MessageSquare } from 'lucide-react'
import { buyerRequestService } from '../../../services/buyerRequestService'
import { matchingService } from '../../../services/adminMatchingService'

const STATUS_COLORS = {
  draft: { label: 'Draft', bg: '#F1F3F5', color: '#495057' },
  open: { label: 'Open', bg: '#FFF0EB', color: '#FF6B35' },
  matching: { label: 'Matching', bg: '#EEF2FF', color: '#6366f1' },
  matched: { label: 'Matched', bg: '#ECFDF5', color: '#10b981' },
  in_negotiation: { label: 'Negotiating', bg: '#FFFBEB', color: '#F59E0B' },
  fulfilled: { label: 'Fulfilled', bg: '#F0FDF4', color: '#16A34A' },
  cancelled: { label: 'Cancelled', bg: '#FEF2F2', color: '#DC2626' },
}

function StatusBadge({ status }) {
  const s = STATUS_COLORS[status] ?? { label: status, bg: '#F1F3F5', color: '#6B7280' }
  return (
    <span className="dst-badge" style={{ background: s.bg, color: s.color }}>
      {s.label}
    </span>
  )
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

export default function DemandStatusTracker({ onSelectDemand, onCreateDemand, onManageDemands }) {
  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [matchStatuses, setMatchStatuses] = useState({})

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await buyerRequestService.list({ page_size: 50, buyer: 'me' })
      const items = Array.isArray(res?.results) ? res.results : Array.isArray(res) ? res : []
      setDemands(items)
      const statusMap = {}
      await Promise.allSettled(
        items.map(async (d) => {
          try {
            const s = await matchingService.getStatus(d.id)
            statusMap[d.id] = s
          } catch {}
        })
      )
      setMatchStatuses(statusMap)
    } catch (err) {
      setDemands([])
      setMatchStatuses({})
      setError(err?.data?.detail || err?.message || 'Could not load your demands.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  if (loading) {
    return (
      <div className="dst-card">
        <h3 className="dst-title">Your Demands</h3>
        <div className="dst-loading">
          <RefreshCw size={16} className="dst-spin" />
          <span>Loading demands…</span>
        </div>
      </div>
    )
  }

  return (
    <div className="dst-card">
      <div className="dst-header">
        <h3 className="dst-title">Your Demands</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="dst-count">{demands.length}</span>
        </div>
      </div>
      {error && (
        <div className="dst-demo-notice">
          <span>{error}</span>
          <button className="dst-retry-btn" onClick={fetchData}>Retry</button>
        </div>
      )}
      <div className="dst-list">
        {demands.length === 0 ? (
          <div className="dst-empty">
            <FileText size={32} strokeWidth={1.5} color="#D1D5DB" />
            <p>No demands yet</p>
            <span>Create your first buyer request to start receiving offers from sellers.</span>
            {onCreateDemand && (
              <button className="dst-create-btn" onClick={onCreateDemand}>
                Create Demand
              </button>
            )}
          </div>
        ) : (
          demands.map((d) => {
            const ms = matchStatuses[d.id]
            const offerCount = ms?.offer_count ?? d.offer_count ?? 0
            const activelySearching = ms?.is_active === true
              && ms?.status === 'matching'
            const negotiationState = ms?.status === 'negotiating'
              || ms?.status === 'offer_accepted' || false
            return (
              <div key={d.id} className="dst-item" onClick={() => onSelectDemand?.(d)}>
                <div className="dst-item-left">
                  <div className="dst-item-icon">
                    <FileText size={16} strokeWidth={1.8} />
                  </div>
                  <div className="dst-item-body">
                    <div className="dst-item-name">{d.title}</div>
                    <div className="dst-item-meta">
                      <StatusBadge status={d.status} />
                      {activelySearching && (
                        <span className="dst-searching-badge">
                          <RefreshCw size={10} className="dst-spin" />
                          Actively searching
                        </span>
                      )}
                      {negotiationState && (
                        <span className="dst-negotiation-badge">
                          <MessageSquare size={10} />
                          Negotiation in progress
                        </span>
                      )}
                      {offerCount > 0 && (
                        <span className="dst-offer-count">{offerCount} offer{offerCount !== 1 ? 's' : ''}</span>
                      )}
                      {typeof ms?.sellers_scored === 'number' && ms.sellers_scored > 0 && (
                        <span className="dst-supplier-count">
                          {ms.sellers_scored} matched supplier{ms.sellers_scored !== 1 ? 's' : ''}
                        </span>
                      )}
                      <span className="dst-time">{timeAgo(d.created_at)}</span>
                    </div>
                  </div>
                </div>
                <ChevronRight size={16} color="#9CA3AF" />
              </div>
            )
          })
        )}
      </div>
      {demands.length > 0 && onManageDemands && (
        <button className="dst-footer-btn" onClick={onManageDemands}>
          Manage all demands <ChevronRight size={14} />
        </button>
      )}
    </div>
  )
}
