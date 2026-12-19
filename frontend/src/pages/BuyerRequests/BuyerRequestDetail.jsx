import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft, MapPin, Calendar, DollarSign, Package, RefreshCw, CheckCircle, User, Edit2, X, Trash2, AlertTriangle, Eye, Image, Upload, Send, MessageCircle } from 'lucide-react'
import { buyerRequestService, offersService, categoryService, walletService, trustService } from '../../services'
import { useApp } from '../../context/AppContext'
import { useRightPanel } from '../../context/RightPanelContext'
import { formatCurrency } from '../../utils/helpers'
import ConfirmModal from '../../components/ConfirmModal'
import ContactFeeModal from '../../components/ContactFeeGate'
import { useContactFeeGate } from '../../components/ContactFeeGate/useContactFeeGate'

const URGENCY_LEVELS = ['low', 'medium', 'high', 'urgent']

const URGENCY_STYLES = {
  urgent:    { bg: '#FEF2F2', color: '#DC2626', label: 'Urgent' },
  high:      { bg: '#FFF7ED', color: '#EA580C', label: 'High' },
  medium:    { bg: '#FFFBEB', color: '#D97706', label: 'Medium' },
  low:       { bg: '#F0FDF4', color: '#16A34A', label: 'Low' },
}

const STATUS_STYLES = {
  open:       { bg: '#F0FDF4', color: '#16A34A', label: 'Open' },
  matched:    { bg: '#EFF6FF', color: '#2563EB', label: 'Matched' },
  accepted:   { bg: '#FFF7ED', color: '#EA580C', label: 'Accepted' },
  completed:  { bg: '#F0FDF4', color: '#059669', label: 'Completed' },
  cancelled:  { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
}

// A demand can be "open" for its owner while still hidden from the public
// marketplace until moderation approves it. Explain that on the detail page so
// a freshly posted demand does not look like it vanished.
const MODERATION_NOTICES = {
  pending_review:     'This request is pending review. It will appear to sellers once an admin approves it.',
  revision_requested: 'An admin requested changes before this request can go public.',
  flagged:            'This request is under review and is not visible to sellers yet.',
  rejected:           'This request was rejected and is not visible to sellers.',
}

const OFFER_STATUS_STYLES = {
  pending:   { bg: '#FFFBEB', color: '#D97706', label: 'Pending' },
  accepted:  { bg: '#F0FDF4', color: '#16A34A', label: 'Accepted' },
  rejected:  { bg: '#FEF2F2', color: '#DC2626', label: 'Rejected' },
  withdrawn: { bg: '#F1F5F9', color: '#64748B', label: 'Withdrawn' },
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export default function BuyerRequestDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const location = useLocation()
  const { isAuthenticated, initializing, isBuyer, isSeller, user, refreshUser } = useApp()
  const isGuest = !isAuthenticated
  const [req, setReq] = useState(null)
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [offersLoading, setOffersLoading] = useState(true)
  const [error, setError] = useState(null)
  const [offersError, setOffersError] = useState(null)
  const [acceptingId, setAcceptingId] = useState(null)
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [editSuccess, setEditSuccess] = useState(false)
  const [categories, setCategories] = useState([])
  const editTimerRef = useRef(null)
  const [rejectingId, setRejectingId] = useState(null)
  const [reportOffer, setReportOffer] = useState(null)
  const [reportReason, setReportReason] = useState('')
  const [reportDesc, setReportDesc] = useState('')
  const [reporting, setReporting] = useState(false)
  const [viewOffer, setViewOffer] = useState(null)
  const [confirmReject, setConfirmReject] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmReturn, setConfirmReturn] = useState(false)
  const [returning, setReturning] = useState(false)
  const [confirmAccept, setConfirmAccept] = useState(null)
  const [acceptError, setAcceptError] = useState(null)
  const [lightboxImage, setLightboxImage] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [brokenImages, setBrokenImages] = useState(new Set())
  const handleImageError = useCallback((imgId) => {
    setBrokenImages((prev) => new Set(prev).add(imgId))
  }, [])
  const [newImageFiles, setNewImageFiles] = useState([])
  const [imagesToDelete, setImagesToDelete] = useState([])
  const [imageUploading, setImageUploading] = useState(false)
  const [sellerAccess, setSellerAccess] = useState(null)
  const [sellerTrustScores, setSellerTrustScores] = useState({})
  const [showContactFeeModal, setShowContactFeeModal] = useState(false)
  const [showFundWalletModal, setShowFundWalletModal] = useState(false)
  const [showNoWalletModal, setShowNoWalletModal] = useState(false)
  const [showErrorModal, setShowErrorModal] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [payingFee, setPayingFee] = useState(false)
  const [startingChat, setStartingChat] = useState(false)
  const { setPanelContent, open: rpOpen } = useRightPanel()
  const contactGate = useContactFeeGate({ audience: 'seller' })
  const { ensureAccess: ensureSellerContactAccess } = contactGate

  useEffect(() => {
    categoryService.list().then((res) => {
      setCategories(Array.isArray(res) ? res : res.results ?? [])
    }).catch(() => {
      setCategories([
        { id: 17, name: 'Office Furniture' },
        { id: 18, name: 'Electronics' },
        { id: 19, name: 'Industrial Supplies' },
        { id: 20, name: 'Printing & Stationery' },
        { id: 21, name: 'Packaging' },
        { id: 22, name: 'IT & Software' },
        { id: 23, name: 'Services' },
        { id: 24, name: 'Other' },
      ])
    })
    return () => { if (editTimerRef.current) clearTimeout(editTimerRef.current) }
  }, [])

  const startEditing = useCallback(() => {
    const categoryId = categories.find((c) => c.name === req?.category_name)?.id ?? req?.category ?? ''
    setEditForm({
      title: req?.title ?? '',
      description: req?.description ?? '',
      budget: req?.budget ?? '',
      quantity: req?.quantity ?? '',
      location: req?.location ?? '',
      urgency: req?.urgency ?? 'medium',
      category: categoryId,
    })
    setEditing(true)
  }, [req, categories])

  const autoEditTriggered = useRef(false)
  useEffect(() => {
    if (isAuthenticated && req && categories.length > 0 && location.state?.autoEdit && !autoEditTriggered.current) {
      autoEditTriggered.current = true
      startEditing()
    }
  }, [isAuthenticated, req, categories, location.state, startEditing])

  const cancelEditing = () => {
    setEditing(false)
    setEditForm({})
    setNewImageFiles([])
    setImagesToDelete([])
  }

  const handleEditField = (field) => (e) => {
    setEditForm((prev) => ({ ...prev, [field]: e.target.value }))
  }

  const handleAddImages = (e) => {
    const files = Array.from(e.target.files)
    setNewImageFiles((prev) => [...prev, ...files])
  }

  const handleRemoveNewImage = (idx) => {
    setNewImageFiles((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleDeleteExistingImage = (imgId) => {
    setImagesToDelete((prev) => [...prev, imgId])
  }

  const saveEdit = async () => {
    setSaving(true)
    try {
      const updated = await buyerRequestService.update(id, {
        ...editForm,
        category: editForm.category ? Number(editForm.category) : undefined,
        quantity: editForm.quantity ? Number(editForm.quantity) : undefined,
      })
      setReq(updated)

      if (imagesToDelete.length > 0) {
        await Promise.all(imagesToDelete.map((imgId) => buyerRequestService.deleteImage(imgId)))
      }

      if (newImageFiles.length > 0) {
        setImageUploading(true)
        await Promise.all(newImageFiles.map((file) => {
          const fd = new FormData()
          fd.append('image', file)
          return buyerRequestService.uploadImage(id, fd)
        }))
        setImageUploading(false)
      }

      if (imagesToDelete.length > 0 || newImageFiles.length > 0) {
        const refreshed = await buyerRequestService.getById(id)
        setReq(refreshed)
      }

      setEditSuccess(true)
      setEditing(false)
      setEditForm({})
      setNewImageFiles([])
      setImagesToDelete([])
      if (editTimerRef.current) clearTimeout(editTimerRef.current)
      editTimerRef.current = setTimeout(() => setEditSuccess(false), 3000)
    } catch (err) {
      alert(err.message ?? 'Failed to update request')
    } finally { setSaving(false) }
  }

  const fetchDetail = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const data = await buyerRequestService.getById(id)
      setReq(data)
    } catch (err) {
      setReq(null)
      setError(err?.data?.detail || err?.message || 'Could not load this request. Please try again.')
    } finally { setLoading(false) }
  }, [id])

  const fetchOffers = useCallback(async () => {
    setOffersLoading(true)
    setOffersError(null)
    try {
      const res = await offersService.listForRequest(id)
      setOffers(Array.isArray(res) ? res : res.results ?? [])
    } catch (err) {
      setOffers([])
      setOffersError(err?.data?.detail || err?.message || 'Could not load offers. Please try again.')
    } finally { setOffersLoading(false) }
  }, [id])

  useEffect(() => {
    const ids = [...new Set(offers.map(o => o.seller_profile?.id).filter(Boolean))]
    if (!ids.length) { setSellerTrustScores({}); return }
    Promise.allSettled(
      ids.map(sid => trustService.getUserScore(sid).then(data => ({ sid, score: parseFloat(data?.score ?? data?.trust_score ?? 0) })))
    ).then(results => {
      const map = {}
      results.forEach(r => {
        if (r.status === 'fulfilled' && r.value && !isNaN(r.value.score)) {
          map[r.value.sid] = r.value.score
        }
      })
      setSellerTrustScores(map)
    })
  }, [offers])

  const handleAccept = useCallback((offerId) => {
    setConfirmAccept(offerId)
    setAcceptError(null)
  }, [])

  const handleConfirmAccept = async () => {
    const offerId = confirmAccept
    setAcceptError(null)
    setAcceptingId(offerId)
    try {
      const data = await offersService.accept(offerId)
      setConfirmAccept(null)
      setOffers((prev) => prev.map((o) => (
        o.id === offerId ? { ...o, ...data, status: 'accepted' } : o
      )))
      setReq((prev) => prev ? {
        ...prev,
        status: 'accepted',
        seller_slots_remaining: 0,
        has_accepted_offer: true,
      } : prev)
      if (data?.order_id) {
        nav(`/orders/${data.order_id}`)
      } else {
        setAcceptError('Offer accepted but no order ID was returned. Check your Orders page.')
      }
    } catch (err) {
      setAcceptError(err.message ?? 'Failed to accept offer')
    } finally { setAcceptingId(null) }
  }

  const handleReject = async (offerId) => {
    setRejectingId(offerId)
    setConfirmReject(null)
    try {
      await offersService.reject(offerId)
      setOffers((prev) => prev.map((o) => o.id === offerId ? { ...o, status: 'rejected' } : o))
    } catch (err) {
      alert(err.message ?? 'Failed to reject offer')
    } finally { setRejectingId(null) }
  }

  const handleOpenReport = useCallback((offer) => {
    setReportOffer(offer)
    setReportReason('')
    setReportDesc('')
  }, [])

  const handleReport = async () => {
    if (!reportReason.trim()) { alert('Please provide a reason for the report.'); return }
    setReporting(true)
    try {
      await offersService.report(reportOffer.id, { reason: reportReason, description: reportDesc })
      alert('Report submitted. Thank you.')
      setReportOffer(null)
    } catch (err) {
      alert(err.message ?? 'Failed to submit report')
    } finally { setReporting(false) }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await buyerRequestService.delete(id)
      nav('/buyer-requests')
    } catch (err) {
      alert(err.message ?? 'Failed to delete request')
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const handleSubmitOffer = useCallback(async () => {
    try {
      const access = await walletService.getContactAccess({ buyer_request_id: id })
      setSellerAccess(access)
      if (access.has_access) {
        nav(`/offers/create?buyer_request=${id}`)
      } else if (access.fee != null && access.duration_days != null) {
        setShowContactFeeModal(true)
      } else {
        throw new Error('Current contact-access pricing is unavailable.')
      }
    } catch (err) {
      setErrorMessage(err?.message ?? 'Could not load the current contact-access fee.')
      setShowErrorModal(true)
    }
  }, [id, nav])

  const handleMessageBuyer = useCallback(async () => {
    if (!req || startingChat) return
    setStartingChat(true)
    try {
      await ensureSellerContactAccess(() => {
        nav('/chat', {
          state: {
            buyerRequestId: req.id,
            demandTitle: req.title,
            demandImage: req.images?.[0]?.image ?? null,
          },
        })
      }, { buyer_request_id: req.id })
    } finally {
      setStartingChat(false)
    }
  }, [ensureSellerContactAccess, nav, req, startingChat])

  const handleConfirmPayFee = async () => {
    setPayingFee(true)
    try {
      const result = await walletService.payContactFee({ buyer_request_id: id })
      if (result.has_access) {
        setSellerAccess(result)
        setShowContactFeeModal(false)
        refreshUser()
        nav(`/offers/create?buyer_request=${id}`)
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

  const handleReturnToMarketplace = async () => {
    setReturning(true)
    try {
      const updated = await buyerRequestService.returnToMarketplace(id)
      setReq(updated)
      fetchOffers()
    } catch (err) {
      alert(err.message ?? 'Failed to return to marketplace')
    } finally {
      setReturning(false)
      setConfirmReturn(false)
    }
  }

  useEffect(() => {
    fetchDetail()
    if (isAuthenticated) {
      fetchOffers()
    } else {
      setOffers([])
      setOffersError(null)
      setOffersLoading(false)
    }
  }, [fetchDetail, fetchOffers, isAuthenticated])

  useEffect(() => {
    if (req?.buyer_id && user?.id && req.buyer_id === user.id && offers.length > 0) {
      buyerRequestService.markOffersViewed({ buyer_request_id: req.id }).catch(() => {})
    }
  }, [req?.id, req?.buyer_id, user?.id, offers.length])

  const scrollToOffersDone = useRef(false)
  useEffect(() => {
    if (isAuthenticated && location.state?.scrollToOffers && !loading && !offersLoading && !scrollToOffersDone.current) {
      scrollToOffersDone.current = true
      setTimeout(() => { rpOpen() }, 300)
    }
  }, [isAuthenticated, location.state?.scrollToOffers, loading, offersLoading, rpOpen])

  const isOwner = isAuthenticated
    && req?.buyer_id != null
    && user?.id != null
    && String(req.buyer_id) === String(user.id)
  const sellerOffers = user?.id != null
    ? offers.filter((offer) => String(offer.seller_profile?.id) === String(user.id))
    : []
  const sellerAttempts = sellerOffers.length
  const sellerHasPendingOffer = sellerOffers.some((offer) => offer.status === 'pending')
  const sellerCannotOffer =
    !isBuyer &&
    (!req ||
      req.status !== 'open' ||
      req.is_public === false ||
      sellerAttempts >= 3 ||
      sellerHasPendingOffer ||
      req.seller_slots_remaining === 0)

  useEffect(() => {
    if (isGuest) {
      setPanelContent(null)
      return
    }
    if (loading || offersLoading) return
    setPanelContent(
      <div className="of-side-section">
        <div className="of-side-header">
          <h3 className="br-side-title">Offers ({offers.length})</h3>
          {!isBuyer && (
            <button className="of-submit-link" onClick={handleSubmitOffer} disabled={sellerCannotOffer}>
              {sellerCannotOffer ? 'Offer Unavailable' : '+ Submit Offer'}
            </button>
          )}
        </div>
        {!isBuyer && req && (
          <div className="br-notice" style={{ padding: 12, marginBottom: 12 }}>
            Marketplace round {req.marketplace_round ?? 1}: {req.seller_slots_remaining ?? '—'} of 5 seller slots remaining.
            {' '}Your offers on this demand: {sellerAttempts}/3. Withdrawing or being rejected frees an active slot but still uses an attempt.
          </div>
        )}
        {offersError && (
          <div className="br-error" style={{ padding: 12 }}>
            <p>{offersError}</p>
            <button className="br-retry-btn" onClick={fetchOffers}><RefreshCw size={14} /> Retry</button>
          </div>
        )}
        {!offersError && !offersLoading && offers.length === 0 && (
          <p className="br-side-text">{isBuyer ? 'No offers received yet.' : 'No offers yet. Be the first to submit one.'}</p>
        )}
        {!offersLoading && offers
          .map((offer) => {
          const oStatus = OFFER_STATUS_STYLES[offer.status] ?? OFFER_STATUS_STYLES.pending
          const isAccepted = offer.status === 'accepted'
          return (
            <div key={offer.id} className={`of-comparison-card${isAccepted ? ' of-comparison-card--accepted' : ''}`}>
              <div className="of-comp-header">
                <span className="of-comp-seller">
                  <User size={12} strokeWidth={2} />
                  {offer.seller_profile?.business_name || offer.seller || 'Seller'}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="br-badge" style={{ background: oStatus.bg, color: oStatus.color }}>
                    {oStatus.label}
                  </span>
                </div>
              </div>
              {offer.seller_profile && (
                <div className="of-comp-rating-row">
                  <a
                    href={`/sellers/${offer.seller_profile.id}/profile`}
                    className="of-comp-seller-link"
                    onClick={(e) => { e.preventDefault(); nav(`/sellers/${offer.seller_profile.id}/profile`) }}
                  >
                    <span className="of-comp-rating-stars">
                      {'★'.repeat(Math.round(offer.seller_profile.overall_rating ?? 0))}
                      {'☆'.repeat(5 - Math.round(offer.seller_profile.overall_rating ?? 0))}
                    </span>
                    <span className="of-comp-rating-value">
                      {offer.seller_profile.overall_rating != null ? offer.seller_profile.overall_rating.toFixed(1) : '—'}
                    </span>
                    <span className="of-comp-rating-reviews">
                      ({offer.seller_profile.total_reviews ?? 0} reviews)
                    </span>
                    {offer.seller_profile.verification_status === 'verified' && (
                      <span className="of-comp-verified">Verified</span>
                    )}
                    {sellerTrustScores[offer.seller_profile.id] != null && (
                      <span className="of-comp-trust" style={{
                        color: sellerTrustScores[offer.seller_profile.id] >= 70 ? '#059669' : sellerTrustScores[offer.seller_profile.id] >= 40 ? '#D97706' : '#DC2626'
                      }}>
                        Trust: {sellerTrustScores[offer.seller_profile.id]}%
                      </span>
                    )}
                  </a>
                </div>
              )}
              <div className="of-comp-detail">
                <div className="of-comp-price">
                  <DollarSign size={14} strokeWidth={2} />
                  <span>{formatCurrency(offer.offered_price, { decimals: 2 })}</span>
                </div>
                <div className="of-comp-delivery">
                  <Package size={13} strokeWidth={1.8} />
                  <span>{offer.delivery_days} days</span>
                </div>
              </div>
              {offer.message && (
                <p className="of-comp-message">{offer.message}</p>
              )}
              <button className="of-view-details-btn" onClick={() => setViewOffer(offer)}>
                <Eye size={13} /> View Details
              </button>
              {(req.status === 'open' || req.status === 'accepted') && !isAccepted && offer.status === 'pending' && isOwner && (
                <div className="of-actions-row">
                  <button
                    className="of-accept-btn"
                    onClick={() => handleAccept(offer.id)}
                    disabled={acceptingId === offer.id}
                  >
                    {acceptingId === offer.id ? 'Accepting…' : <><CheckCircle size={14} /> Accept</>}
                  </button>
                  <button
                    className="of-reject-btn"
                    onClick={() => setConfirmReject(offer)}
                    disabled={rejectingId === offer.id}
                  >
                    {rejectingId === offer.id ? 'Rejecting…' : <><X size={14} /> Reject</>}
                  </button>
                </div>
              )}
              {isAccepted && (
                <div className="of-accepted-badge">
                  <CheckCircle size={14} /> Accepted
                </div>
              )}
              {offer.status === 'rejected' && isOwner && (
                <button className="of-report-btn" onClick={() => handleOpenReport(offer)}>
                  <AlertTriangle size={13} /> Report Seller
                </button>
              )}
            </div>
          )
        })}
      </div>,
      '', 'Offers'
    )
    return () => setPanelContent(null)
  }, [loading, offersLoading, offers, offersError, req, isGuest, isBuyer, isOwner, setPanelContent, nav, sellerTrustScores,
    fetchOffers, handleSubmitOffer, handleOpenReport, handleAccept, acceptingId, rejectingId,
    sellerAttempts, sellerCannotOffer])

  if (loading || initializing) {
    return (
      <div className="page-left">
        <div className="br-loading"><div className="br-spinner" /><span>Loading…</span></div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page-left">
        <div className="br-error">
          <p>{error}</p>
          <button className="br-retry-btn" onClick={fetchDetail}><RefreshCw size={14} /> Retry</button>
        </div>
      </div>
    )
  }

  if (!req) {
    return (
      <div className="page-left">
        <div className="br-empty">
          <h3>Request not found</h3>
          <p>This buyer request may have been removed.</p>
        </div>
      </div>
    )
  }

  const urgency = URGENCY_STYLES[req.urgency] ?? URGENCY_STYLES.medium
  const status  = STATUS_STYLES[req.status] ?? STATUS_STYLES.open
  return (
    <>
      <div className="page-left-wrapper">
        <div className="page-left br-detail-page">
        <div className="br-detail">
          <div className="br-detail-topbar">
            <button className="br-back-btn" onClick={() => nav(isGuest ? '/' : '/buyer-requests')}>
              <ArrowLeft size={16} /> {isGuest ? 'Back to all demands' : 'Back to requests'}
            </button>
            <div className="br-detail-topbar-right">
              {isOwner && !editing && (
                <button className="br-delete-btn" onClick={() => setConfirmDelete(true)} title="Delete request">
                  <Trash2 size={14} /> Delete
                </button>
              )}
              {isOwner && req.status === 'open' && !editing && (
                <button className="br-edit-btn" onClick={startEditing}>
                  <Edit2 size={14} /> Edit
                </button>
              )}
              {isOwner && req.negotiation_status === 'in_negotiation' && req.status === 'open' && !editing && (
                <button className="br-edit-btn" onClick={() => setConfirmReturn(true)}>
                  <RefreshCw size={14} /> Return To Marketplace
                </button>
              )}
              {editing && (
                <button className="br-edit-btn br-edit-btn--cancel" onClick={cancelEditing}>
                  <X size={14} /> Cancel
                </button>
              )}
            </div>
          </div>

          {isGuest && req.status === 'open' && (
            <div className="br-detail-guest-cta">
              <div className="br-detail-guest-copy">
                <strong>Want to supply this demand?</strong>
                <span>Sign in to submit an offer to the buyer.</span>
              </div>
              <button
                className="auth-btn br-detail-guest-offer"
                onClick={() => nav('/login', { state: { from: `/offers/create?buyer_request=${id}` } })}
              >
                <Send size={16} /> Sign in to Offer
              </button>
            </div>
          )}

          {isAuthenticated && isSeller && !isOwner && !editing && (
            <div className="br-detail-guest-cta br-detail-seller-message-cta">
              <div className="br-detail-guest-copy">
                <strong>Interested in this demand?</strong>
                <span>Start a conversation with the buyer.</span>
              </div>
              <button
                type="button"
                className="auth-btn br-detail-guest-offer"
                onClick={handleMessageBuyer}
                disabled={startingChat}
              >
                <MessageCircle size={16} />
                {startingChat ? 'Checking access…' : 'Message Buyer'}
              </button>
            </div>
          )}

          {editSuccess && (
            <div className="br-success-banner">
              <CheckCircle size={20} />
              <div className="br-success-banner-text">
                <strong>Your request has been updated!</strong>
                <span>Changes saved successfully.</span>
              </div>
            </div>
          )}

          {isOwner && MODERATION_NOTICES[req.moderation_status] && (
            <div className="br-notice" style={{ margin: '0 0 12px' }}>
              {MODERATION_NOTICES[req.moderation_status]}
            </div>
          )}

          {req.status === 'open' && req.marketplace_round != null && req.seller_slots_remaining != null && (
            <div className="br-notice" style={{ margin: '0 0 12px' }}>
              Marketplace round {req.marketplace_round}: {req.seller_slots_remaining} of 5 seller slots remaining.
              {' '}A new round begins only after five different sellers are rejected and no offer has been accepted.
            </div>
          )}

          {(req.has_accepted_offer || req.status === 'accepted') && (
            <div className="br-notice" style={{ margin: '0 0 12px' }}>
              One or more offers have been accepted. You can accept additional pending offers; each creates a separate order.
              {' '}This demand will not return to the marketplace.
            </div>
          )}

          {editing && isAuthenticated ? (
            <div className="br-edit-form">
              <div className="br-detail-header">
                <div className="br-detail-badges">
                  <span className={`br-badge br-badge--${req.urgency}`}>{urgency.label}</span>
                  <span className={`br-badge br-badge--${req.status}`}>{status.label}</span>
                </div>
              </div>

              <div className="auth-field">
                <label className="auth-label">Title *</label>
                <input className="auth-input" value={editForm.title} onChange={handleEditField('title')} required />
              </div>

              <div className="auth-field">
                <label className="auth-label">Description</label>
                <textarea className="auth-input br-textarea" value={editForm.description} onChange={handleEditField('description')} rows={4} />
              </div>

              <div className="br-field-row">
                <div className="auth-field">
                  <label className="auth-label">Budget *</label>
                  <input className="auth-input" type="number" step="0.01" min="0.01" value={editForm.budget} onChange={handleEditField('budget')} required />
                </div>
                <div className="auth-field">
                  <label className="auth-label">Quantity</label>
                  <input className="auth-input" type="number" min="1" value={editForm.quantity} onChange={handleEditField('quantity')} placeholder="1" />
                </div>
              </div>

              <div className="br-field-row">
                <div className="auth-field">
                  <label className="auth-label">Category</label>
                  <select className="auth-input" value={editForm.category} onChange={handleEditField('category')}>
                    <option value="">-- Select --</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="auth-field">
                  <label className="auth-label">Urgency</label>
                  <select className="auth-input" value={editForm.urgency} onChange={handleEditField('urgency')}>
                    {URGENCY_LEVELS.map((u) => (
                      <option key={u} value={u}>{u.charAt(0).toUpperCase() + u.slice(1)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="auth-field">
                <label className="auth-label">Location</label>
                <input className="auth-input" value={editForm.location} onChange={handleEditField('location')} placeholder="e.g. New York, NY" />
              </div>

              <div className="br-edit-images-section">
                <label className="auth-label">Images</label>
                {(req.images ?? []).filter((img) => !imagesToDelete.includes(img.id)).length > 0 && (
                  <div className="br-edit-image-grid">
                    {req.images.filter((img) => !imagesToDelete.includes(img.id)).map((img) => (
                      <div key={img.id} className="br-edit-image-item">
                        <img src={img.image} alt={img.alt_text ?? ''} />
                        <button className="br-edit-image-delete" onClick={() => handleDeleteExistingImage(img.id)} title="Remove image">
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {newImageFiles.length > 0 && (
                  <div className="br-edit-image-grid">
                    {newImageFiles.map((file, i) => (
                      <div key={i} className="br-edit-image-item br-edit-image-item--new">
                        <img src={URL.createObjectURL(file)} alt="" />
                        <button className="br-edit-image-delete" onClick={() => handleRemoveNewImage(i)} title="Remove">
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <label className="br-edit-image-add-btn">
                  <Upload size={16} />
                  <span>Add Images</span>
                  <input type="file" accept="image/*" multiple hidden onChange={handleAddImages} />
                </label>
              </div>

              <div className="br-edit-actions">
                <button className="auth-btn" onClick={saveEdit} disabled={saving || imageUploading}>
                  {imageUploading ? 'Saving images…' : saving ? 'Saving…' : 'Save Changes'}
                </button>
                <button className="br-cancel-btn" onClick={cancelEditing} disabled={saving}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <div className="br-detail-header">
                <div className="br-detail-badges">
                  <span className={`br-badge br-badge--${req.urgency}`}>{urgency.label}</span>
                  <span className={`br-badge br-badge--${req.status}`}>{status.label}</span>
                </div>
                <h1 className="br-detail-title">{req.title}</h1>
              </div>

              <div className="br-meta-grid">
                <div className="br-meta-card br-meta-card--logistics">
                  <span className="br-meta-card-label">Core Logistics</span>
                  <div className="br-meta-card-body">
                    <div className="br-meta-row"><DollarSign size={14} /> Budget: {req.budget ? formatCurrency(req.budget, { decimals: 2 }) : '—'}</div>
                    <div className="br-meta-row"><Package size={14} /> Quantity: {req.quantity ?? '—'}</div>
                  </div>
                </div>
                <div className="br-meta-card br-meta-card--sourcing">
                  <span className="br-meta-card-label">Sourcing Details</span>
                  <div className="br-meta-card-body">
                    <div className="br-meta-row"><MapPin size={14} /> Location: {req.location || '—'}</div>
                    <div className="br-meta-row"><Calendar size={14} /> Posted: {formatDate(req.created_at) || '—'}</div>
                  </div>
                </div>
                <div className="br-meta-card br-meta-card--buyer">
                  <span className="br-meta-card-label">{isGuest ? 'Posted By' : 'Buyer Contact'}</span>
                  <div className="br-meta-card-body">
                    <div className="br-meta-row"><User size={14} /> {req.buyer_name || 'Anonymous buyer'}</div>
                  </div>
                </div>
              </div>

              <div className="br-detail-details-card">
                {req.category_name && (
                  <div className="br-detail-details-item">
                    <span className="br-detail-details-label">Category</span>
                    <span className="br-detail-details-value">{req.category_name}</span>
                  </div>
                )}
                {req.description && (
                  <div className="br-detail-details-item">
                    <span className="br-detail-details-label">Description</span>
                    <p className="br-detail-details-value br-detail-details-desc">{req.description}</p>
                  </div>
                )}
              </div>

              <div className="br-detail-images-banner">
                <span className="br-detail-images-label">Images</span>
                {req.images && req.images.filter((img) => !brokenImages.has(img.id)).length > 0 ? (
                  <div className="br-detail-images-track">
                    {req.images.filter((img) => !brokenImages.has(img.id)).map((img) => (
                      <div key={img.id} className="br-detail-image-card" onClick={() => { setLightboxImage(img); setZoom(1) }}>
                        <img src={img.image} alt={img.alt_text ?? ''} onError={() => handleImageError(img.id)} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="br-detail-images-empty">
                    <Image size={32} strokeWidth={1} />
                    <span>No images uploaded yet.</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      </div>

      {viewOffer && (
        <div className="modal-overlay" onClick={() => setViewOffer(null)}>
          <div className="offer-detail-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Offer Details</h3>
              <button className="report-modal-close" onClick={() => setViewOffer(null)}><X size={18} /></button>
            </div>
            <div className="offer-detail-body">
              <div className="offer-detail-row">
                <span className="offer-detail-label">Seller</span>
                <span className="offer-detail-value"><User size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />{viewOffer.seller ?? '—'}</span>
              </div>
              <div className="offer-detail-row">
                <span className="offer-detail-label">Price</span>
                <span className="offer-detail-value offer-detail-price">{formatCurrency(viewOffer.offered_price, { decimals: 2 })}</span>
              </div>
              <div className="offer-detail-row">
                <span className="offer-detail-label">Delivery</span>
                <span className="offer-detail-value">{viewOffer.delivery_days} days</span>
              </div>
              <div className="offer-detail-row">
                <span className="offer-detail-label">Status</span>
                <span className="offer-detail-value">{viewOffer.status ?? '—'}</span>
              </div>
              <div className="offer-detail-row">
                <span className="offer-detail-label">Submitted</span>
                <span className="offer-detail-value">{formatDate(viewOffer.created_at)}</span>
              </div>
              {viewOffer.warranty_info && (
                <div className="offer-detail-row">
                  <span className="offer-detail-label">Warranty</span>
                  <span className="offer-detail-value">{viewOffer.warranty_info}</span>
                </div>
              )}
              {viewOffer.message && (
                <div className="offer-detail-field">
                  <span className="offer-detail-label">Message</span>
                  <p className="offer-detail-message">{viewOffer.message}</p>
                </div>
              )}
              {viewOffer.attachments && viewOffer.attachments.length > 0 && (
                <div className="offer-detail-field">
                  <span className="offer-detail-label">Attachments ({viewOffer.attachments.length})</span>
                  <ul className="offer-detail-attachments">
                    {viewOffer.attachments.map((att, i) => (
                      <li key={att.id ?? i}><a href={att.file} target="_blank" rel="noopener noreferrer">{att.description || `Attachment ${i + 1}`}</a></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {lightboxImage && (
        <div className="img-lb-overlay" onClick={() => setLightboxImage(null)}>
          <div className="img-lb-content" onClick={(e) => e.stopPropagation()}>
            <button className="img-lb-close" onClick={() => setLightboxImage(null)}>
              <X size={22} />
            </button>
            <div className="img-lb-controls">
              <button onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}>−</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(z => Math.min(4, z + 0.25))}>+</button>
            </div>
            <div className="img-lb-image-wrap">
              <img
                src={lightboxImage.image}
                alt={lightboxImage.alt_text ?? ''}
                style={{ transform: `scale(${zoom})` }}
                onWheel={(e) => { e.preventDefault(); setZoom(z => Math.max(0.5, Math.min(4, z - e.deltaY * 0.001))) }}
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDelete}
        title="Delete Request"
        message="Are you sure you want to delete this request? This cannot be undone."
        confirmLabel={deleting ? 'Deleting\u2026' : 'Delete'}
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />

      <ConfirmModal
        open={confirmReturn}
        title="Return to Marketplace"
        message="A new marketplace round begins only after five different sellers are rejected, no pending offers remain, and no offer has been accepted."
        confirmLabel={returning ? 'Returning\u2026' : 'Return'}
        cancelLabel="Cancel"
        variant="primary"
        onConfirm={handleReturnToMarketplace}
        onCancel={() => setConfirmReturn(false)}
      />

      <ConfirmModal
        open={!!confirmAccept}
        title="Accept Offer"
        message="Accept this offer? A separate order and verification-pending escrow will be created. Other pending offers will remain open for you to accept or reject."
        confirmLabel={acceptingId === confirmAccept ? 'Accepting\u2026' : 'Accept'}
        cancelLabel="Cancel"
        variant="primary"
        onConfirm={handleConfirmAccept}
        onCancel={() => { setConfirmAccept(null); setAcceptError(null) }}
        disabled={acceptingId === confirmAccept}
        error={acceptError}
      />

      {confirmReject && (
        <div className="modal-overlay" onClick={() => setConfirmReject(null)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Reject Offer?</h3>
              <button className="report-modal-close" onClick={() => setConfirmReject(null)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">This frees the seller’s active slot but still uses one of their three total attempts on this demand.</p>
            <div className="report-modal-actions">
              <button className="of-accept-btn of-accept-btn--danger" onClick={() => handleReject(confirmReject.id)} disabled={rejectingId === confirmReject.id}>
                {rejectingId === confirmReject.id ? 'Rejecting…' : 'Confirm Reject'}
              </button>
              <button className="br-cancel-btn" onClick={() => setConfirmReject(null)} disabled={rejectingId === confirmReject.id}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <ContactFeeModal gate={contactGate} />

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
                {payingFee ? 'Processing…' : `Pay ₦${sellerAccess?.fee}`}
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

      {reportOffer && (
        <div className="modal-overlay" onClick={() => setReportOffer(null)}>
          <div className="report-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Report Seller</h3>
              <button className="report-modal-close" onClick={() => setReportOffer(null)}><X size={18} /></button>
            </div>
            <p className="report-modal-sub">Report <strong>{reportOffer.seller}</strong> for their offer on this request.</p>
            <div className="auth-field">
              <label className="auth-label">Reason *</label>
              <select className="auth-input" value={reportReason} onChange={(e) => setReportReason(e.target.value)}>
                <option value="">-- Select --</option>
                <option value="spam">Spam or irrelevant offer</option>
                <option value="fraud">Suspected fraud</option>
                <option value="misleading">Misleading information</option>
                <option value="harassment">Harassment or abusive behavior</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="auth-field">
              <label className="auth-label">Description</label>
              <textarea className="auth-input br-textarea" rows={4} value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)} placeholder="Provide additional details…" />
            </div>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={handleReport} disabled={reporting}>
                {reporting ? 'Submitting…' : 'Submit Report'}
              </button>
              <button className="br-cancel-btn" onClick={() => setReportOffer(null)} disabled={reporting}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
