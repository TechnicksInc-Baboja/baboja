import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, RefreshCw, AlertTriangle, Briefcase, Clock, DollarSign, Filter, Shield, X, ChevronRight } from 'lucide-react'
import { buyerRequestService } from '../../../services/buyerRequestService'
import { categoryService } from '../../../services/categoryService'
import { walletService } from '../../../services'
import { matchingService } from '../../../services/adminMatchingService'
import { useApp } from '../../../context/AppContext'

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

export default function MatchOpportunitiesFeed() {
  const nav = useNavigate()
  const { refreshUser } = useApp()
  const [demands, setDemands] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [trustScore, setTrustScore] = useState(null)
  const [trustScoreLoading, setTrustScoreLoading] = useState(true)
  const [matchedDemandIds, setMatchedDemandIds] = useState(new Set())
  const [matchError, setMatchError] = useState(null)
  const [sellerAccess, setSellerAccess] = useState(null)
  const [showContactFeeModal, setShowContactFeeModal] = useState(false)
  const [showFundWalletModal, setShowFundWalletModal] = useState(false)
  const [showNoWalletModal, setShowNoWalletModal] = useState(false)
  const [showErrorModal, setShowErrorModal] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [payingFee, setPayingFee] = useState(false)
  const [targetDemand, setTargetDemand] = useState(null)

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    setMatchError(null)
    setTrustScoreLoading(true)
    try {
      const [demandsRes, catsRes, trustRes, notifRes] = await Promise.allSettled([
        buyerRequestService.list({ status: 'open', page_size: 50 }),
        categoryService.list(),
        matchingService.getMyTrustScore(),
        matchingService.getMyNotificationLogs(),
      ])
      if (demandsRes.status === 'fulfilled') {
        const d = demandsRes.value
        setDemands(Array.isArray(d?.results) ? d.results : Array.isArray(d) ? d : [])
      } else {
        setDemands([])
        setError(demandsRes.reason?.message ?? 'Failed to load open buyer requests.')
      }
      if (catsRes.status === 'fulfilled') {
        const c = catsRes.value
        setCategories(Array.isArray(c?.results) ? c.results : Array.isArray(c) ? c : [])
      }
      if (trustRes.status === 'fulfilled') {
        const ts = parseFloat(trustRes.value?.trust_score ?? trustRes.value?.score)
        setTrustScore(isNaN(ts) ? null : ts)
      } else {
        setTrustScore(null)
      }
      if (notifRes.status === 'fulfilled') {
        const logs = Array.isArray(notifRes.value) ? notifRes.value : []
        setMatchedDemandIds(new Set(
          logs
            .filter((log) => log.status === 'sent' && log.demand_id != null)
            .map((log) => String(log.demand_id)),
        ))
      } else {
        setMatchedDemandIds(new Set())
        setMatchError(notifRes.reason?.message ?? 'Could not load matching status.')
      }
    } catch (err) {
      setError(err.message ?? 'Failed to load opportunities')
    } finally {
      setLoading(false)
      setTrustScoreLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  const handleSubmitOffer = async (demand) => {
    setTargetDemand(demand)
    try {
      const access = await walletService.getContactAccess()
      if (access.has_access) {
        nav(`/offers/create?buyer_request=${demand.id}`)
      } else {
        if (access.fee == null || access.duration_days == null) {
          throw new Error('Current contact-access pricing is unavailable.')
        }
        setSellerAccess(access)
        setShowContactFeeModal(true)
      }
    } catch (err) {
      setErrorMessage(err?.message ?? 'Could not load the current contact-access fee.')
      setShowErrorModal(true)
    }
  }

  const handleConfirmPayFee = async () => {
    setPayingFee(true)
    try {
      const result = await walletService.payContactFee()
      if (result.has_access) {
        setShowContactFeeModal(false)
        refreshUser()
        if (targetDemand) {
          nav(`/offers/create?buyer_request=${targetDemand.id}`)
        }
      }
    } catch (err) {
      const data = err?.data ?? {}
      setShowContactFeeModal(false)
      if (!data.has_access && data.error?.includes('No wallet')) {
        setShowNoWalletModal(true)
      } else if (!data.has_access && data.balance !== undefined && Number(data.balance) < Number(data.fee)) {
        setShowFundWalletModal(true)
      } else {
        setErrorMessage(data?.error ?? 'Failed to process payment. Please try again.')
        setShowErrorModal(true)
      }
    } finally {
      setPayingFee(false)
    }
  }

  const filtered = demands.filter((d) => {
    if (search && !d.title?.toLowerCase().includes(search.toLowerCase())) return false
    if (categoryFilter && d.category !== parseInt(categoryFilter) && d.category?.id !== parseInt(categoryFilter)) return false
    return true
  })

  const matchedCount = matchedDemandIds.size
  const orderedDemands = [...filtered].sort((a, b) => (
    Number(matchedDemandIds.has(String(b.id))) - Number(matchedDemandIds.has(String(a.id)))
  ))

  return (
    <div className="mof-card">
      <div className="mof-header">
        <div className="mof-header-left">
          <h3 className="mof-title">Open buyer demands</h3>
          <span className={`mof-match-badge${matchedCount === 0 ? ' mof-match-badge--empty' : ''}`}>
            {loading ? 'Checking matches…' : matchError ? 'Match status unavailable' : `${matchedCount} ${matchedCount === 1 ? 'match' : 'matches'}`}
          </span>
          {trustScore !== null && (
            <span className="mof-trust-badge" style={{
              background: trustScore >= 70 ? '#ECFDF5' : trustScore >= 40 ? '#FFFBEB' : '#FEF2F2',
              color: trustScore >= 70 ? '#059669' : trustScore >= 40 ? '#D97706' : '#DC2626'
            }}>
              <Shield size={11} strokeWidth={2.5} /> Trust: {trustScore}%
            </span>
          )}
          {trustScoreLoading && <span className="mof-trust-loading" style={{ fontSize: 11, color: '#9CA3AF' }}>loading trust…</span>}
        </div>
        <button className="mof-refresh-btn" onClick={fetchData} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'mof-spin' : ''} />
        </button>
      </div>

      <div className="mof-toolbar">
        <div className="mof-search-wrap">
          <Search size={14} color="#9CA3AF" />
          <input
            className="mof-search"
            placeholder="Search demands…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="mof-filter-wrap">
          <Filter size={14} color="#9CA3AF" />
          <select className="mof-filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="mof-error">
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      {matchError && (
        <div className="mof-error" role="alert">
          <AlertTriangle size={14} />
          <span>Matching status unavailable: {matchError}</span>
        </div>
      )}

      {!loading && !matchError && (
        <div className={`mof-match-summary${matchedCount > 0 ? ' mof-match-summary--active' : ''}`} role="status">
          {matchedCount > 0
            ? `${matchedCount} active ${matchedCount === 1 ? 'match' : 'matches'} from the matching engine.`
            : 'No active matches yet. Open buyer demands are still available to browse below.'}
        </div>
      )}

      {loading && (
        <div className="mof-loading">
          <RefreshCw size={16} className="mof-spin" />
          <span>Loading opportunities…</span>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="mof-empty">
          <Briefcase size={32} strokeWidth={1.5} color="#D1D5DB" />
          <p>No matching opportunities found</p>
        </div>
      )}

      <div className="mof-list">
        {orderedDemands.map((d) => {
          const catName = typeof d.category === 'object' ? d.category?.name : ''
          const isMatched = matchedDemandIds.has(String(d.id))
          return (
            <div key={d.id} className={`mof-item ${isMatched ? 'mof-item--matched' : ''}`}>
              <div className="mof-item-top">
                <h4 className="mof-item-title">{d.title}</h4>
                {isMatched && (
                  <span className="mof-matched-tag">Matched</span>
                )}
              </div>
              {d.description && <p className="mof-item-desc">{d.description}</p>}
              <div className="mof-item-meta">
                {catName && <span><Briefcase size={12} /> {catName}</span>}
                {d.budget_max && <span><DollarSign size={12} /> Up to ₦{parseFloat(d.budget_max).toLocaleString()}</span>}
                <span><Clock size={12} /> {timeAgo(d.created_at)}</span>
              </div>
              <button className="mof-submit-btn" onClick={() => handleSubmitOffer(d)}>
                Submit Offer
              </button>
            </div>
          )
        })}
      </div>

      {!loading && demands.length > 0 && (
        <button className="db-opportunity-footer" onClick={() => nav('/browse')}>
          Browse all demands <ChevronRight size={14} />
        </button>
      )}

      {showContactFeeModal && (
        <div className="modal-overlay" onClick={() => setShowContactFeeModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Unlock Contact Access</h3>
              <button className="report-modal-close" onClick={() => setShowContactFeeModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text" style={{ marginTop: 8 }}>
              <strong>₦{sellerAccess?.fee}</strong> will be deducted from your wallet for <strong>{sellerAccess?.duration_days} days</strong> of unlimited contact access to buyers.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={handleConfirmPayFee} disabled={payingFee}>
                {payingFee ? 'Processing\u2026' : `Pay \u20A6${sellerAccess?.fee}`}
              </button>
              <button className="br-cancel-btn" onClick={() => setShowContactFeeModal(false)} disabled={payingFee}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showFundWalletModal && (
        <div className="modal-overlay" onClick={() => setShowFundWalletModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Wallet Balance Too Low</h3>
              <button className="report-modal-close" onClick={() => setShowFundWalletModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">
              You need at least <strong>₦{sellerAccess?.fee}</strong> in your wallet to unlock buyer contact. Please fund your wallet and try again.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => { setShowFundWalletModal(false); nav('/wallet') }}>
                Fund Wallet
              </button>
              <button className="br-cancel-btn" onClick={() => setShowFundWalletModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showNoWalletModal && (
        <div className="modal-overlay" onClick={() => setShowNoWalletModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>No Wallet Connected</h3>
              <button className="report-modal-close" onClick={() => setShowNoWalletModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">
              You need to set up a wallet to unlock buyer contact. Please create your wallet first and try again.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => { setShowNoWalletModal(false); nav('/wallet') }}>
                Create Wallet
              </button>
              <button className="br-cancel-btn" onClick={() => setShowNoWalletModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showErrorModal && (
        <div className="modal-overlay" onClick={() => setShowErrorModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Payment Failed</h3>
              <button className="report-modal-close" onClick={() => setShowErrorModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">{errorMessage}</p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => setShowErrorModal(false)}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
