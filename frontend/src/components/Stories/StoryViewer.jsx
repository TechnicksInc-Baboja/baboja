import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft, ChevronRight, ExternalLink, Flag, Heart, Share2,
  Star, ThumbsUp, Trash2, X, EyeOff,
} from 'lucide-react'
import { discoveryService, storyService } from '../../services'
import { initials } from '../../utils/helpers'

const REACTIONS = [
  { kind: 'like', label: 'Like', icon: Heart },
  { kind: 'interested', label: 'Interested', icon: Star },
  { kind: 'celebrate', label: 'Celebrate', icon: ThumbsUp },
]

const REPORT_REASONS = [
  { value: 'spam', label: 'Spam' },
  { value: 'misleading', label: 'Misleading' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'inappropriate', label: 'Inappropriate' },
  { value: 'other', label: 'Other' },
]

function timeAgo(iso) {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function hoursLeft(iso) {
  return Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 3_600_000))
}


export default function StoryViewer({ stories, index, onIndexChange, onClose, onRemove, onOpenDemand }) {
  const story = stories[index]
  const [myReaction, setMyReaction] = useState(null)
  const [reactionCount, setReactionCount] = useState(0)
  const [notice, setNotice] = useState(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState('spam')
  const [busy, setBusy] = useState(false)

  const storyId = story?.id
  const isMine = Boolean(story?.is_mine)
  const expired = Boolean(story?.is_expired)
  const shownAt = useRef(0)

  useEffect(() => {
    if (!story) return
    setMyReaction(story.my_reaction ?? null)
    setReactionCount(story.reaction_count ?? 0)
    setNotice(null)
    setReportOpen(false)
    if (!story.is_mine) storyService.view(story.id).catch(() => {})
  }, [storyId]) // eslint-disable-line react-hooks/exhaustive-deps

  // An impression is the Story actually opened in the viewer, not the tray
  // ring. Completion means it stayed open long enough to be read.
  useEffect(() => {
    if (!story || story.is_mine) return undefined
    const id = story.id
    shownAt.current = Date.now()
    discoveryService.trackEvents({ event: 'story_impression', object: 'story', id }).catch(() => {})
    return () => {
      if (Date.now() - shownAt.current >= 3000) {
        discoveryService.trackEvents({ event: 'story_completion', object: 'story', id }).catch(() => {})
      }
    }
  }, [storyId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (stories.length === 0) {
      onClose()
    } else if (index > stories.length - 1) {
      onIndexChange(stories.length - 1)
    }
  }, [stories.length, index, onClose, onIndexChange])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft' && index > 0) onIndexChange(index - 1)
      if (event.key === 'ArrowRight' && index < stories.length - 1) onIndexChange(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, stories.length, onClose, onIndexChange])

  const progress = useMemo(() => {
    if (!story) return 0
    const start = Date.parse(story.created_at)
    const end = Date.parse(story.expires_at)
    const total = Math.max(1, end - start)
    return Math.min(100, Math.max(0, ((end - Date.now()) / total) * 100))
  }, [story])

  const remaining = story ? hoursLeft(story.expires_at) : 0

  const handleReact = useCallback(async (kind) => {
    if (!story) return
    try {
      if (myReaction === kind) {
        const res = await storyService.unreact(story.id)
        setMyReaction(null)
        setReactionCount(res?.reaction_count ?? 0)
      } else {
        const res = await storyService.react(story.id, kind)
        setMyReaction(res?.my_reaction ?? kind)
        setReactionCount(res?.reaction_count ?? reactionCount + 1)
      }
    } catch (err) {
      setNotice(err?.message || 'Could not record your reaction.')
    }
  }, [story, myReaction, reactionCount])

  const handleShare = useCallback(async () => {
    if (!story) return
    const url = `${window.location.origin}/buyer-requests/${story.demand.id}`
    const text = story.body || `Buyer demand: ${story.demand.title}`
    try {
      if (navigator.share) {
        await navigator.share({ title: story.demand.title, text, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setNotice('Demand link copied to your clipboard.')
    } catch {
      setNotice('Could not share this Story.')
    }
  }, [story])

  const handleHide = useCallback(async () => {
    if (!story) return
    try {
      await storyService.hide(story.id)
      onRemove(story.id)
      if (stories.length <= 1) onClose()
    } catch (err) {
      setNotice(err?.message || 'Could not hide this Story.')
    }
  }, [story, stories.length, onRemove, onClose])

  const handleDelete = useCallback(async () => {
    if (!story) return
    if (!window.confirm('Delete this Story?')) return
    try {
      await storyService.remove(story.id)
      onRemove(story.id)
      if (stories.length <= 1) onClose()
    } catch (err) {
      setNotice(err?.message || 'Could not delete this Story.')
    }
  }, [story, stories.length, onRemove, onClose])

  const handleReport = useCallback(async () => {
    if (!story) return
    setBusy(true)
    try {
      await storyService.report(story.id, { reason: reportReason })
      setReportOpen(false)
      setNotice('Reported. Our team will review this Story.')
    } catch (err) {
      setNotice(err?.message || 'Could not report this Story.')
    } finally {
      setBusy(false)
    }
  }, [story, reportReason])

  if (!story) return null

  const media = story.media?.[0]

  return (
    <div className="st-overlay" role="dialog" aria-modal="true" aria-label="Buyer Story">
      <div className="st-viewer">
        <div className="st-progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>

        <header className="st-head">
          <div className="st-head-person">
            {story.creator_avatar
              ? <img className="st-avatar" src={story.creator_avatar} alt="" />
              : <span className="st-avatar st-avatar--fallback">{initials(story.creator_name)}</span>}
            <div>
              <p className="st-name">{isMine ? 'Your Story' : story.creator_name}</p>
              <p className="st-meta">{timeAgo(story.created_at)} · {remaining > 0 ? `${remaining}h left` : 'Expired'}</p>
            </div>
          </div>
          <div className="st-head-actions">
            <button type="button" className="st-icon-btn" onClick={onClose} aria-label="Close story"><X size={18} /></button>
          </div>
        </header>

        <div className="st-stage">
          {media?.media_type === 'video' ? (
            <video className="st-media" src={media.url} controls playsInline />
          ) : media?.url ? (
            <img className="st-media" src={media.url} alt="" />
          ) : (
            <div className="st-text-stage"><p>{story.body}</p></div>
          )}
          {media && story.body && <p className="st-caption">{story.body}</p>}
        </div>

        <div className={`st-demand${story.demand.is_available_for_offers ? '' : ' st-demand--inactive'}`}>
          <div>
            <p className="st-demand-label">Linked buyer demand</p>
            <p className="st-demand-title">{story.demand.title}</p>
            <p className="st-demand-status">
              {story.demand.status_display}
              {!story.demand.is_available_for_offers && ' · no longer accepting offers'}
            </p>
          </div>
          <button
            type="button"
            className="st-demand-btn"
            disabled={!story.demand.is_open}
            onClick={() => onOpenDemand(story.demand.id)}
          >
            {story.demand.action_label}
            <ExternalLink size={14} />
          </button>
        </div>

        {notice && <p className="st-notice" role="status">{notice}</p>}

        <footer className="st-actions">
          {!isMine && !expired && (
            <div className="st-reactions" aria-label="React to this Story">
              {REACTIONS.map(({ kind, label, icon: Icon }) => (
                <button
                  key={kind}
                  type="button"
                  className={`st-react${myReaction === kind ? ' st-react--active' : ''}`}
                  onClick={() => handleReact(kind)}
                  aria-pressed={myReaction === kind}
                >
                  <Icon size={15} /> {label}
                  {myReaction === kind && reactionCount > 0 ? ` · ${reactionCount}` : ''}
                </button>
              ))}
            </div>
          )}

          <div className="st-secondary-actions">
            <button type="button" className="st-icon-btn" onClick={handleShare} aria-label="Share linked demand"><Share2 size={16} /></button>
            {!isMine && (
              <>
                <button type="button" className="st-icon-btn" onClick={handleHide} aria-label="Hide this Story"><EyeOff size={16} /></button>
                <button type="button" className="st-icon-btn" onClick={() => setReportOpen((open) => !open)} aria-label="Report this Story"><Flag size={16} /></button>
              </>
            )}
            {isMine && (
              <button type="button" className="st-icon-btn" onClick={handleDelete} aria-label="Delete this Story"><Trash2 size={16} /></button>
            )}
          </div>
        </footer>

        {reportOpen && (
          <div className="st-report">
            <label className="st-report-label" htmlFor="story-report-reason">Why are you reporting this Story?</label>
            <select
              id="story-report-reason"
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
            >
              {REPORT_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>{reason.label}</option>
              ))}
            </select>
            <button type="button" className="st-report-submit" onClick={handleReport} disabled={busy}>
              {busy ? 'Sending…' : 'Report'}
            </button>
          </div>
        )}

        {index > 0 && (
          <button type="button" className="st-nav st-nav--prev" onClick={() => onIndexChange(index - 1)} aria-label="Previous Story">
            <ChevronLeft size={20} />
          </button>
        )}
        {index < stories.length - 1 && (
          <button type="button" className="st-nav st-nav--next" onClick={() => onIndexChange(index + 1)} aria-label="Next Story">
            <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  )
}
