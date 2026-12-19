import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Film, Loader2, Plus, RefreshCw, Volume2, VolumeX } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { discoveryService, reelsService } from '../../services'
import ReelCard from './ReelCard'
import ReelComposer from './ReelComposer'
import './reels.css'

const PAGE_SIZE = 20

const TABS = [
  { key: 'feed', label: 'For you' },
  { key: 'mine', label: 'My Reels' },
]

/**
 * Buyer Reels: a vertical, snapping video feed. Only the active Reel and its
 * neighbours mount a <video>; the rest show their poster. Watch progress is
 * reported from the player itself, never counted from an open alone.
 */
export default function ReelsPage() {
  const nav = useNavigate()
  const { isBuyer, isSeller } = useApp()
  const sellerOnly = isSeller && !isBuyer

  const [tab, setTab] = useState('feed')
  const activeTab = sellerOnly ? 'feed' : tab
  const [items, setItems] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [muted, setMuted] = useState(true)
  const [composerOpen, setComposerOpen] = useState(false)
  const [pricing, setPricing] = useState({
    sellerPostFee: null,
    sellerReelDurationHours: null,
    commentAccessFee: null,
    commentAccessHours: null,
  })
  const [limits, setLimits] = useState({
    enabled: true,
    maxDurationMs: 60000,
    maxVideoBytes: 50 * 1024 * 1024,
    allowedFormats: ['mp4', 'webm', 'mov'],
  })
  const feedRef = useRef(null)
  const hashHandled = useRef(false)
  const seenReels = useRef(new Set())
  const lastActiveReel = useRef(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setItems([])
    setCount(0)
    setPage(1)
    setActiveIndex(0)

    const request = activeTab === 'mine'
      ? reelsService.mine().then((res) => {
          if (!active) return
          setItems(res?.results ?? [])
          setCount(res?.count ?? 0)
        })
      : reelsService.feed({ page: 1, page_size: PAGE_SIZE }).then((res) => {
          if (!active) return
          setItems(res?.results ?? [])
          setCount(res?.count ?? 0)
          if (res?.max_duration_ms || res?.max_video_bytes) {
            setLimits({
              enabled: res.enabled !== false,
              maxDurationMs: res.max_duration_ms ?? 60000,
              maxVideoBytes: res.max_video_bytes ?? 50 * 1024 * 1024,
              allowedFormats: Array.isArray(res.allowed_video_formats)
                ? res.allowed_video_formats
                : ['mp4', 'webm', 'mov'],
            })
          } else if (res?.enabled === false) {
            setLimits((current) => ({ ...current, enabled: false }))
          }
          setPricing((current) => ({
            ...current,
            sellerPostFee: res?.seller_post_fee ?? current.sellerPostFee,
            sellerReelDurationHours: res?.seller_reel_duration_hours
              ?? current.sellerReelDurationHours,
            commentAccessFee: res?.comment_access_fee ?? current.commentAccessFee,
            commentAccessHours: res?.comment_access_hours ?? current.commentAccessHours,
          }))
        })

    request
      .catch((err) => { if (active) setError(err?.message || 'Could not load Reels.') })
      .finally(() => { if (active) setLoading(false) })

    return () => { active = false }
  }, [activeTab, reloadKey])

  useEffect(() => {
    const root = feedRef.current
    if (!root || items.length === 0) return undefined

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          setActiveIndex(Number(entry.target.dataset.reelIndex))
        }
      })
    }, { root, threshold: [0.6] })

    root.querySelectorAll('[data-reel-index]').forEach((slide) => observer.observe(slide))
    return () => observer.disconnect()
  }, [items, activeTab])

  // The Reel being viewed is the impression. Meeting it again in this session
  // is a replay, a stronger signal than the first impression.
  useEffect(() => {
    const reel = items[activeIndex]
    if (!reel || reel.is_mine || lastActiveReel.current === reel.id) return
    const replay = seenReels.current.has(reel.id)
    seenReels.current.add(reel.id)
    lastActiveReel.current = reel.id
    discoveryService.trackEvents({
      event: replay ? 'reel_replay' : 'reel_impression',
      object: 'reel',
      id: reel.id,
    }).catch(() => {})
  }, [activeIndex, items])

  // A shared link points at `#reel-<id>`; open that Reel once the feed arrives.
  useEffect(() => {
    if (loading || items.length === 0 || hashHandled.current) return
    const match = window.location.hash.match(/^#reel-(\d+)$/)
    if (!match) return
    const index = items.findIndex((row) => String(row.id) === match[1])
    if (index < 0) return
    hashHandled.current = true
    setActiveIndex(index)
    const slide = feedRef.current?.querySelector(`[data-reel-index="${index}"]`)
    if (slide && feedRef.current) feedRef.current.scrollTop = slide.offsetTop
  }, [loading, items])

  const loadMore = useCallback(async () => {
    if (activeTab !== 'feed' || loadingMore || items.length >= count) return
    setLoadingMore(true)
    try {
      const nextPage = page + 1
      const res = await reelsService.feed({ page: nextPage, page_size: PAGE_SIZE })
      setItems((prev) => {
        const seen = new Set(prev.map((row) => row.id))
        return [...prev, ...(res?.results ?? []).filter((row) => !seen.has(row.id))]
      })
      setCount(res?.count ?? count)
      setPage(nextPage)
    } catch {
      setError('Could not load more Reels.')
    } finally {
      setLoadingMore(false)
    }
  }, [activeTab, loadingMore, items.length, count, page])

  const openDemand = useCallback((id) => nav(`/buyer-requests/${id}`), [nav])
  const handleRemove = useCallback((id) => {
    setItems((rows) => rows.filter((row) => row.id !== id))
    setCount((value) => Math.max(0, value - 1))
  }, [])

  const handleCreated = useCallback(() => {
    setComposerOpen(false)
    setTab('mine')
    setReloadKey((value) => value + 1)
  }, [])
  const visibleTabs = sellerOnly ? TABS.slice(0, 1) : TABS
  const commentAccessDurationLabel = pricing.commentAccessHours == null
    ? 'configured-duration'
    : `${pricing.commentAccessHours}-hour`

  return (
    <div className="page-left rl-page">
      <header className="rl-page-head">
        <div className="rl-page-copy">
          <h2 className="rl-page-title"><Film size={22} /> Reels</h2>
          <p className="rl-page-sub">
            {sellerOnly
              ? `Browse buyer Reels linked to open demands. Commenting requires a paid ${commentAccessDurationLabel} access pass.`
              : 'Buyer Reels show open demands; seller showcases give buyers a quick look at what sellers offer. Web Reels start muted; tap the speaker for sound.'}
          </p>
        </div>
        <div className="rl-page-tools">
          {isBuyer ? (
            <button type="button" className="rl-compose-btn" onClick={() => setComposerOpen(true)}>
              <Plus size={15} /> New Reel
            </button>
          ) : null}
          <button
            type="button"
            className="ex-refresh"
            onClick={() => setMuted((value) => !value)}
            aria-label={muted ? 'Unmute Reels' : 'Mute Reels'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button
            type="button"
            className="ex-refresh"
            onClick={() => setReloadKey((value) => value + 1)}
            aria-label="Refresh Reels"
          >
            <RefreshCw size={15} className={loading ? 'ex-spin' : ''} />
          </button>
        </div>
      </header>

      <div className="rl-tabs" role="tablist" aria-label="Reels feed">
        {visibleTabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={activeTab === item.key}
            className={`rl-tab${activeTab === item.key ? ' rl-tab--active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && items.length === 0 ? (
        <div className="br-error">
          <p>{error}</p>
          <button type="button" className="br-retry-btn" onClick={() => setReloadKey((value) => value + 1)}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : error ? (
        <div className="br-notice" role="alert">{error}</div>
      ) : null}

      {loading ? (
        <div className="br-loading">
          <div className="br-spinner" />
          <span>Loading Reels…</span>
        </div>
      ) : items.length === 0 ? (
        <div className="br-empty">
          <div className="br-empty-icon"><Film size={28} /></div>
          <h3>
            {!limits.enabled
              ? 'Reels are unavailable'
              : activeTab === 'mine'
                ? (isBuyer || isSeller ? 'No Reels yet' : 'Reels are for buyers and sellers')
                : 'No eligible Reels right now'}
          </h3>
          <p>
            {!limits.enabled
              ? 'The platform has paused Reels for now. Check back later.'
              : activeTab === 'mine'
                ? isBuyer
                  ? 'Turn one of your approved demands into a short video sellers can watch.'
                  : 'Buyer and seller Reels appear here for their intended audience.'
                : sellerOnly
                    ? `Buyer Reels appear while their linked demands are open and approved. Commenting requires a paid ${commentAccessDurationLabel} access pass.`
                    : `Buyer Reels appear while their linked demands are open and approved. Seller showcases are available to buyers for ${pricing.sellerReelDurationHours ?? 'the configured period'} hours.`}
          </p>
          {limits.enabled && activeTab === 'mine' && isBuyer ? (
            <button type="button" className="br-empty-btn" onClick={() => setComposerOpen(true)}>
              <Plus size={15} /> Create a Reel
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="rl-frame">
            <div className="rl-feed" ref={feedRef} key={`${activeTab}-${reloadKey}`}>
              {items.map((reel, index) => (
                <ReelCard
                  key={reel.id}
                  reel={reel}
                  index={index}
                  active={index === activeIndex}
                  shouldMount={Math.abs(index - activeIndex) <= 1}
                  muted={muted}
                  onToggleMute={() => setMuted((value) => !value)}
                  onOpenDemand={openDemand}
                  onRemove={handleRemove}
                  commentAccessFee={pricing.commentAccessFee}
                  commentAccessHours={pricing.commentAccessHours}
                  sellerReelDurationHours={pricing.sellerReelDurationHours}
                />
              ))}
            </div>
          </div>
          {activeTab === 'feed' && items.length < count ? (
            <div className="rl-more">
              <button type="button" className="br-retry-btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? <Loader2 size={14} className="ex-spin" /> : null}
                {loadingMore ? 'Loading…' : 'Load more Reels'}
              </button>
            </div>
          ) : null}
        </>
      )}

      {composerOpen ? (
        <ReelComposer
          maxDurationMs={limits.maxDurationMs}
          maxVideoBytes={limits.maxVideoBytes}
          allowedFormats={limits.allowedFormats}
          isBuyer={isBuyer}
          isSeller={isSeller}
          sellerPostFee={pricing.sellerPostFee}
          sellerReelDurationHours={pricing.sellerReelDurationHours}
          onClose={() => setComposerOpen(false)}
          onCreated={handleCreated}
        />
      ) : null}
    </div>
  )
}
