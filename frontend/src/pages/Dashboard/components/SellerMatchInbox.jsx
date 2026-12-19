import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Clock, AlertTriangle, RefreshCw, DollarSign, MapPin, History, Send, ChevronRight, CheckCircle } from 'lucide-react'
import { matchingService } from '../../../services/adminMatchingService'
import { walletService } from '../../../services'

const OFFER_STATUS_META = {
  sent:     { label: 'Awaiting review',       cls: 'smi-ostate-sent' },
  accepted: { label: 'Accepted',              cls: 'smi-ostate-accepted' },
  rejected: { label: 'Rejected',              cls: 'smi-ostate-rejected' },
  expired:  { label: 'Expired',               cls: 'smi-ostate-expired' },
}

const LOG_STATUS_META = {
  sent:      { label: 'Waiting for you', cls: 'smi-logstate-sent' },
  responded: { label: 'Responded',       cls: 'smi-logstate-responded' },
  expired:   { label: 'Expired',         cls: 'smi-logstate-expired' },
}

function formatCountdown(hours) {
  if (hours === null || hours === undefined) return 'Expired'
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m left`
  if (hours < 24) return `${Math.round(hours)}h left`
  return `${Math.round(hours / 24)}d left`
}

export default function SellerMatchInbox() {
  const nav = useNavigate()
  const [logs, setLogs] = useState([])
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [promptNotice, setPromptNotice] = useState(null)
  const [guardLoading, setGuardLoading] = useState(null)

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      const [logsRes, offersRes] = await Promise.all([
        matchingService.getMyNotificationLogs(),
        matchingService.getMyOfferTracking().catch(() => null),
      ])
      setLogs(Array.isArray(logsRes) ? logsRes : [])
      setOffers(Array.isArray(offersRes?.results) ? offersRes.results
        : Array.isArray(offersRes) ? offersRes : [])
    } catch (err) {
      setError(err?.message ?? 'Failed to load matching updates')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  const openOpportunities = logs.filter((l) => l.status === 'sent')
  const historyLogs = logs.filter((l) => l.status !== 'sent')

  const handleSubmitOffer = async (log) => {
    if (guardLoading) return
    setGuardLoading(log.demand_id)
    setPromptNotice(null)
    try {
      // The general opportunities feed owns the display/fee modals; the
      // contact-access guard here either passes through or points there.
      const access = await walletService.getContactAccess()
      if (access?.has_access) {
        nav(`/offers/create?buyer_request=${log.demand_id}`)
      } else {
        setPromptNotice(
          'Contact access is required to respond. Open the full Opportunities feed to unlock buyer contacts.',
        )
      }
    } catch {
      setPromptNotice(
        'Contact access could not be verified. Open the full Opportunities feed to submit your offer.',
      )
    } finally {
      setGuardLoading(null)
    }
  }

  return (
    <div className="smi-card">
      <div className="smi-header">
        <h3 className="smi-title"><Bell size={16} /> Match inbox</h3>
        <button className="smi-refresh-btn" onClick={fetchData} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'smi-spin' : ''} />
        </button>
      </div>

      {loading && (
        <div className="smi-loading">
          <RefreshCw size={16} className="smi-spin" />
          <span>Loading your match opportunities…</span>
        </div>
      )}

      {error && (
        <div className="smi-error">
          <AlertTriangle size={14} />
          <span>{error}</span>
          <button className="smi-retry-btn" onClick={fetchData}>Retry</button>
        </div>
      )}

      {!loading && !error && (
        <>
          {openOpportunities.length > 0 && (
            <div className="smi-nudge">
              <Clock size={14} />
              <span>
                {openOpportunities.length} new opportunit{openOpportunities.length !== 1 ? 'ies' : 'y'} waiting.
                Respond promptly — supply your availability before it expires.
              </span>
            </div>
          )}

          {openOpportunities.length === 0 && historyLogs.length === 0 && (
            <div className="smi-empty">
              <Bell size={30} strokeWidth={1.5} color="#D1D5DB" />
              <p>No new matching opportunities yet</p>
              <span>When a buyer demand matches what you supply, it lands here.</span>
            </div>
          )}

          <div className="smi-sections">
            {openOpportunities.length > 0 && (
              <div className="smi-section">
                <div className="smi-section-title">New opportunities</div>
                <div className="smi-list">
                  {openOpportunities.map((log) => {
                    const urgent = log.expires_in_hours !== null && log.expires_in_hours <= 12
                    return (
                      <div key={`${log.demand_id}-${log.id}`} className="smi-item">
                        <div className="smi-item-top">
                          <span className="smi-demand-title">{log.demand_title ?? `Demand #${log.demand_id}`}</span>
                          {log.expires_in_hours !== null && (
                            <span className={`smi-countdown ${urgent ? 'smi-countdown-urgent' : ''}`}>
                              <Clock size={11} />
                              {formatCountdown(log.expires_in_hours)}
                            </span>
                          )}
                        </div>
                        <div className="smi-item-meta">
                          {log.demand_budget && (
                            <span className="smi-meta-chip"><DollarSign size={11} /> ₦{parseFloat(log.demand_budget).toLocaleString()}</span>
                          )}
                          {log.response_window_hours !== null && (
                            <span className="smi-meta-chip"><MapPin size={11} /> {log.response_window_hours}h response window</span>
                          )}
                        </div>
                        <button
                          className="smi-respond-btn"
                          onClick={() => handleSubmitOffer(log)}
                          disabled={guardLoading !== null}
                        >
                          {guardLoading === log.demand_id
                            ? <><RefreshCw size={13} className="smi-spin" /> Checking access…</>
                            : <><Send size={13} /> Submit offer</>}
                          <ChevronRight size={13} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {offers.length > 0 && (
              <div className="smi-section">
                <div className="smi-section-title">Your submitted offers</div>
                <div className="smi-list smi-offers">
                  {offers.map((t) => {
                    const meta = OFFER_STATUS_META[t.offer_status] ?? { label: t.offer_status, cls: 'smi-ostate-sent' }
                    return (
                      <div key={`${t.demand_id}-${t.seller_id}`} className="smi-offer-row">
                        <span className="smi-offer-title">{t.demand_title ?? `Demand #${t.demand_id}`}</span>
                        <span className={`smi-ostate ${meta.cls}`}>{meta.label}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {historyLogs.length > 0 && (
              <div className="smi-section">
                <div className="smi-section-title"><History size={12} /> Matching history</div>
                <div className="smi-list smi-history">
                  {historyLogs.map((l) => {
                    const meta = LOG_STATUS_META[l.status] ?? { label: l.status, cls: 'smi-logstate-sent' }
                    return (
                      <div key={`${l.demand_id}-${l.id}`} className="smi-history-row">
                        <span className="smi-history-title">{l.demand_title ?? `Demand #${l.demand_id}`}</span>
                        <span className={`smi-logstate ${meta.cls}`}>
                          {meta.label === 'Responded' && <CheckCircle size={10} />}
                          {meta.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {promptNotice && (
            <div className="smi-notice">
              <AlertTriangle size={13} />
              <span>{promptNotice}</span>
            </div>
          )}

          <button className="smi-feed-link" onClick={() => nav('/buyer-requests')}>
            Browse all buyer requests <ChevronRight size={13} />
          </button>
        </>
      )}
    </div>
  )
}
