import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight, Bookmark, Flag, MessageCircle, Play, Send, ThumbsUp, Trash2,
  Volume2, VolumeX, X,
} from 'lucide-react'
import { reelsService } from '../../services'
import { initials } from '../../utils/helpers'

const REPORT_REASONS = [
  { value: 'spam', label: 'Spam' },
  { value: 'misleading', label: 'Misleading' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'inappropriate', label: 'Inappropriate' },
  { value: 'other', label: 'Other' },
]

/**
 * One Reel in the vertical feed. The video element only exists for the active
 * Reel and its immediate neighbours; everything else renders the poster. Real
 * playback progress is reported, so ranking can tell a watch from an open.
 */
export default function ReelCard({
  reel,
  index,
  active,
  shouldMount,
  muted,
  onToggleMute,
  onOpenDemand,
  onRemove,
  commentAccessFee,
  commentAccessHours,
  sellerReelDurationHours,
}) {
  const videoRef = useRef(null)
  const watchedRef = useRef(0)
  const lastTimeRef = useRef(0)
  const furthestRef = useRef(0)

  const [paused, setPaused] = useState(false)
  const [playbackFailed, setPlaybackFailed] = useState(false)
  const [liked, setLiked] = useState(Boolean(reel.my_like))
  const [likeCount, setLikeCount] = useState(reel.like_count ?? 0)
  const [saved, setSaved] = useState(Boolean(reel.my_save))
  const [saveCount, setSaveCount] = useState(reel.save_count ?? 0)
  const [shareCount, setShareCount] = useState(reel.share_count ?? 0)
  const [commentCount, setCommentCount] = useState(reel.comment_count ?? 0)
  const [notice, setNotice] = useState(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState('spam')
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comments, setComments] = useState([])
  const [commentText, setCommentText] = useState('')
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentSubmitting, setCommentSubmitting] = useState(false)
  const [commentAccess, setCommentAccess] = useState(null)
  const [commentAccessLoading, setCommentAccessLoading] = useState(false)
  const [commentError, setCommentError] = useState('')
  const [shareFallbackUrl, setShareFallbackUrl] = useState('')

  const isMine = Boolean(reel.is_mine)
  const demandOpen = Boolean(reel.demand?.is_open)
  const effectiveCommentAccessFee = commentAccess?.fee ?? commentAccessFee
  const effectiveCommentAccessHours = commentAccess?.duration_hours ?? commentAccessHours

  const flushView = useCallback(() => {
    if (watchedRef.current < 1000) return
    reelsService.view(reel.id, {
      watched_ms: Math.round(watchedRef.current),
      completed: furthestRef.current >= 0.9,
    }).catch(() => {})
  }, [reel.id])

  useEffect(() => () => flushView(), [flushView])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (active && !paused) {
      const playPromise = el.play()
      playPromise?.catch(() => {
        setPlaybackFailed(true)
        setPaused(true)
      })
    } else {
      el.pause()
    }
    if (!active) flushView()
  }, [active, paused, shouldMount, flushView])

  const togglePlayback = () => {
    if (!active) return
    const el = videoRef.current
    if (paused) {
      setPlaybackFailed(false)
      setPaused(false)
    } else {
      el?.pause()
      setPaused(true)
    }
  }

  const toggleMute = () => {
    const el = videoRef.current
    if (el) el.muted = !muted
    onToggleMute()
  }

  const handleTimeUpdate = () => {
    const el = videoRef.current
    if (!el || !active) return
    const time = el.currentTime
    const delta = time - lastTimeRef.current
    if (delta > 0 && delta < 1.5) watchedRef.current += delta * 1000
    lastTimeRef.current = time
    if (el.duration > 0) {
      furthestRef.current = Math.max(furthestRef.current, time / el.duration)
    }
  }

  const handleLike = async () => {
    if (isMine) return
    const next = !liked
    setLiked(next)
    try {
      const res = next ? await reelsService.like(reel.id) : await reelsService.unlike(reel.id)
      setLikeCount(res?.like_count ?? likeCount)
    } catch {
      setLiked(!next)
      setNotice('Could not update your like.')
    }
  }

  const handleSave = async () => {
    const next = !saved
    setSaved(next)
    try {
      const res = next ? await reelsService.save(reel.id) : await reelsService.unsave(reel.id)
      setSaveCount(res?.save_count ?? saveCount)
    } catch {
      setSaved(!next)
      setNotice('Could not update your saved Reels.')
    }
  }

  const recordShare = async () => {
    try {
      const res = await reelsService.share(reel.id)
      setShareCount(res?.share_count ?? shareCount + 1)
    } catch {
      setNotice('Reel shared, but its share count could not be updated.')
    }
  }

  const handleShare = async () => {
    const url = `${window.location.origin}/reels#reel-${reel.id}`
    const title = reel.demand?.title || reel.caption || reel.creator_name
    let shared = false

    setShareFallbackUrl('')
    if (navigator.share) {
      try {
        await navigator.share({
          title,
          text: reel.caption || title,
          url,
        })
        shared = true
        setNotice('Reel shared.')
      } catch (error) {
        if (error?.name === 'AbortError') {
          setNotice('Share cancelled.')
          return
        }
      }
    }

    if (!shared) {
      try {
        await navigator.clipboard.writeText(url)
        setNotice('Link copied to your clipboard.')
      } catch {
        setShareFallbackUrl(url)
        setNotice('Could not copy the link. Copy it below, then confirm.')
        return
      }
    }

    await recordShare()
  }

  const confirmManualShare = async () => {
    setShareFallbackUrl('')
    setNotice('Reel shared.')
    await recordShare()
  }

  const openComments = async () => {
    setCommentsOpen(true)
    setCommentsLoading(true)
    setCommentError('')
    try {
      const [result, access] = await Promise.all([
        reelsService.comments(reel.id),
        reel.is_mine || reel.creator_is_seller
          ? Promise.resolve({ has_access: true })
          : reelsService.commentAccess(),
      ])
      setComments(result?.results ?? [])
      setCommentCount(result?.count ?? reel.comment_count ?? 0)
      setCommentAccess(access)
    } catch (err) {
      setCommentError(err?.message || 'Could not load Reel comments.')
    } finally {
      setCommentsLoading(false)
    }
  }

  const unlockComments = async () => {
    setCommentAccessLoading(true)
    setCommentError('')
    try {
      const access = await reelsService.purchaseCommentAccess()
      setCommentAccess(access)
    } catch (err) {
      setCommentError(err?.message || 'Could not unlock Reel comments.')
    } finally {
      setCommentAccessLoading(false)
    }
  }

  const submitComment = async (event) => {
    event.preventDefault()
    const content = commentText.trim()
    if (!content) return
    setCommentSubmitting(true)
    setCommentError('')
    try {
      const created = await reelsService.comment(reel.id, { content })
      setComments((current) => [created, ...current])
      setCommentCount(created.comment_count ?? commentCount + 1)
      setCommentText('')
    } catch (err) {
      if (err?.status === 402) setCommentAccess({ has_access: false })
      setCommentError(err?.message || 'Could not post your comment.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const handleRemove = async () => {
    if (!window.confirm('Delete this Reel?')) return
    try {
      await reelsService.remove(reel.id)
      onRemove?.(reel.id)
    } catch {
      setNotice('Could not delete this Reel.')
    }
  }

  const handleReport = async () => {
    try {
      await reelsService.report(reel.id, { reason: reportReason })
      setReportOpen(false)
      setNotice('Reported. Our team will review this Reel.')
    } catch (err) {
      setNotice(err?.message || 'Could not report this Reel.')
    }
  }

  return (
    <article
      className="rl-slide"
      id={`reel-${reel.id}`}
      data-reel-index={index}
      aria-label={`Reel by ${reel.creator_name}`}
    >
      {shouldMount ? (
        <video
          ref={videoRef}
          className="rl-video"
          src={reel.video_url}
          poster={reel.thumbnail_url || undefined}
          muted={muted}
          autoPlay
          loop
          playsInline
          preload="metadata"
          onTimeUpdate={handleTimeUpdate}
          onPlaying={() => setPlaybackFailed(false)}
          onError={() => {
            setPlaybackFailed(true)
            setPaused(true)
          }}
          onClick={togglePlayback}
        />
      ) : reel.thumbnail_url ? (
        <img className="rl-video" src={reel.thumbnail_url} alt="" />
      ) : (
        <div className="rl-video rl-video--stage" />
      )}

      <div className="rl-shade" aria-hidden="true" />

      {active && paused ? (
        <button
          type="button"
          className="rl-paused"
          onClick={togglePlayback}
          aria-label={playbackFailed ? 'Play Reel' : 'Resume Reel'}
        >
          <Play size={30} />
        </button>
      ) : null}

      <button
        type="button"
        className="rl-mute"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute Reels' : 'Mute Reels'}
      >
        {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </button>

      <header className="rl-creator">
        <span className="rl-avatar">{initials(reel.creator_name)}</span>
        <span className="rl-creator-copy">
          <strong>{isMine ? 'Your Reel' : reel.creator_name}</strong>
          <small>
            {reel.creator_is_seller
              ? 'Seller showcase'
              : reel.creator_is_following ? 'Following · Buyer' : 'Buyer'}
            {reel.demand?.category_name ? ` · ${reel.demand.category_name}` : ''}
            {reel.moderation_status && reel.moderation_status !== 'approved'
              ? ` · ${reel.moderation_status.replace(/_/g, ' ')}`
              : ''}
          </small>
        </span>
      </header>

      <div className="rl-rail">
        <button
          type="button"
          className={`rl-rail-btn${liked ? ' rl-rail-btn--on' : ''}`}
          onClick={handleLike}
          disabled={isMine}
          aria-label={liked ? 'Unlike Reel' : 'Like Reel'}
          aria-pressed={liked}
        >
          <span className="rl-rail-icon">
            <ThumbsUp size={21} fill={liked ? 'currentColor' : 'none'} />
          </span>
          <span className="rl-rail-label">Like</span>
          <span>{likeCount}</span>
        </button>
        <button
          type="button"
          className={`rl-rail-btn${saved ? ' rl-rail-btn--on' : ''}`}
          onClick={handleSave}
          aria-label={saved ? 'Remove from saved Reels' : 'Save Reel'}
          aria-pressed={saved}
        >
          <span className="rl-rail-icon">
            <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
          </span>
          <span className="rl-rail-label">Save</span>
          <span>{saveCount}</span>
        </button>
        <button
          type="button"
          className="rl-rail-btn"
          onClick={openComments}
          aria-label="Comment on Reel"
        >
          <span className="rl-rail-icon"><MessageCircle size={20} /></span>
          <span className="rl-rail-label">Comment</span>
          <span>{commentCount}</span>
        </button>
        <button type="button" className="rl-rail-btn" onClick={handleShare} aria-label="Share Reel">
          <span className="rl-rail-icon"><Send size={19} /></span>
          <span className="rl-rail-label">Share</span>
          <span>{shareCount}</span>
        </button>
        {isMine ? (
          <button type="button" className="rl-rail-btn" onClick={handleRemove} aria-label="Delete Reel">
            <Trash2 size={19} />
          </button>
        ) : (
          <button
            type="button"
            className="rl-rail-btn"
            onClick={() => setReportOpen(true)}
            aria-label="Report Reel"
          >
            <Flag size={18} />
          </button>
        )}
      </div>

      <footer className="rl-bottom">
        {reel.caption ? <p className="rl-caption">{reel.caption}</p> : null}

        {reel.demand ? <div className={`rl-demand${demandOpen ? '' : ' rl-demand--closed'}`}>
          <div className="rl-demand-copy">
            <span className="rl-demand-label">Linked buyer demand</span>
            <strong>{reel.demand.title}</strong>
            <small>
              {reel.demand.status_display}
              {reel.demand.location ? ` · ${reel.demand.location}` : ''}
              {demandOpen ? '' : ' · no longer accepting offers'}
            </small>
          </div>
          <button
            type="button"
            className="rl-demand-btn"
            onClick={() => onOpenDemand?.(reel.demand.id)}
            disabled={!demandOpen}
          >
            {reel.demand.action_label}
            <ArrowRight size={14} />
          </button>
        </div> : (
          <div className="rl-showcase-tag">
            Seller showcase · visible to buyers for {sellerReelDurationHours ?? 'the configured period'} hours
          </div>
        )}

        {notice ? <p className="rl-notice" role="status">{notice}</p> : null}
        {shareFallbackUrl ? (
          <div className="rl-share-fallback" role="group" aria-label="Copy Reel link">
            <label htmlFor={`reel-share-link-${reel.id}`}>Copy this Reel link</label>
            <input
              id={`reel-share-link-${reel.id}`}
              type="text"
              value={shareFallbackUrl}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
              aria-label="Reel link"
            />
            <button type="button" onClick={confirmManualShare}>I copied the link</button>
          </div>
        ) : null}
      </footer>

      {reportOpen ? (
        <div className="modal-overlay" onClick={() => setReportOpen(false)}>
          <div
            className="rl-report"
            role="dialog"
            aria-modal="true"
            aria-label="Report this Reel"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>Report this Reel</h3>
            <div className="rl-report-chips">
              {REPORT_REASONS.map((reason) => (
                <button
                  key={reason.value}
                  type="button"
                  className={`rl-report-chip${reportReason === reason.value ? ' rl-report-chip--on' : ''}`}
                  onClick={() => setReportReason(reason.value)}
                  aria-pressed={reportReason === reason.value}
                >
                  {reason.label}
                </button>
              ))}
            </div>
            <div className="rl-report-actions">
              <button type="button" className="br-cancel-btn" onClick={() => setReportOpen(false)}>
                Cancel
              </button>
              <button type="button" className="auth-btn" onClick={handleReport}>
                Submit report
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {commentsOpen ? (
        <div className="rl-comments-overlay" onClick={() => setCommentsOpen(false)}>
          <section
            className="rl-comments"
            role="dialog"
            aria-modal="true"
            aria-label="Reel comments"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="rl-comments-head">
              <div>
                <h3>Comments</h3>
                <span>{commentCount} comments</span>
              </div>
              <button
                type="button"
                className="st-icon-btn"
                onClick={() => setCommentsOpen(false)}
                aria-label="Close comments"
              >
                <X size={18} />
              </button>
            </header>
            <div className="rl-comments-list" aria-live="polite">
              {commentsLoading ? <p className="rl-comments-empty">Loading comments…</p> : null}
              {!commentsLoading && comments.length === 0
                ? <p className="rl-comments-empty">No comments yet. Start the conversation.</p>
                : null}
              {comments.map((comment) => (
                <article className="rl-comment" key={comment.id}>
                  <strong>{comment.user_name}</strong>
                  <p>{comment.content}</p>
                </article>
              ))}
            </div>
            {!reel.is_mine && !reel.creator_is_seller && !commentAccess?.has_access ? (
              <div className="rl-comment-paywall">
                {effectiveCommentAccessFee != null && effectiveCommentAccessHours != null ? (
                  <p>
                    Pay ₦{Number(effectiveCommentAccessFee).toLocaleString()} once to comment
                    on buyer Reels for {effectiveCommentAccessHours} hours.
                  </p>
                ) : <p>Current comment-access pricing is unavailable. Refresh Reels and try again.</p>}
                <button
                  type="button"
                  className="auth-btn"
                  onClick={unlockComments}
                  disabled={commentAccessLoading || commentsLoading || effectiveCommentAccessFee == null}
                >
                  {commentAccessLoading
                    ? 'Unlocking…'
                    : effectiveCommentAccessFee == null
                      ? 'Fee unavailable'
                      : `Unlock comments · ₦${Number(effectiveCommentAccessFee).toLocaleString()}`}
                </button>
              </div>
            ) : (
              <form className="rl-comment-form" onSubmit={submitComment}>
                <label className="sr-only" htmlFor={`reel-comment-${reel.id}`}>Write a comment</label>
                <textarea
                  id={`reel-comment-${reel.id}`}
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  maxLength={1000}
                  rows={2}
                  placeholder="Add a comment…"
                  disabled={commentsLoading || commentSubmitting}
                />
                <button
                  type="submit"
                  className="auth-btn"
                  disabled={!commentText.trim() || commentsLoading || commentSubmitting}
                >
                  {commentSubmitting ? 'Posting…' : 'Post'}
                </button>
              </form>
            )}
            {commentError ? <p className="rl-comment-error" role="alert">{commentError}</p> : null}
          </section>
        </div>
      ) : null}
    </article>
  )
}
