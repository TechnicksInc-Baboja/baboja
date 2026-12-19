import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { matchingService, storyService } from '../../services'
import { initials } from '../../utils/helpers'
import StoryComposer from './StoryComposer'
import StoryViewer from './StoryViewer'

export default function StoryTray() {
  const nav = useNavigate()
  const { isAuthenticated, isBuyer, isSeller, user } = useApp()
  const [stories, setStories] = useState([])
  const [enabled, setEnabled] = useState(true)
  const [expiryHours, setExpiryHours] = useState(24)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [viewerIndex, setViewerIndex] = useState(null)
  const [composerOpen, setComposerOpen] = useState(false)

  const load = useCallback(async () => {
    if (!isAuthenticated) return
    setLoading(true)
    setError(null)
    try {
      const res = await storyService.feed({ page_size: 30 })
      let feedStories = res?.results ?? []
      if (isSeller && res?.enabled !== false) {
        const logs = await matchingService.getMyNotificationLogs()
        const rows = Array.isArray(logs) ? logs : logs?.results
        const matchedDemandIds = new Set(
          (Array.isArray(rows) ? rows : []).map((log) => String(log.demand_id)),
        )
        feedStories = feedStories.filter((story) => (
          matchedDemandIds.has(String(story.demand?.id))
        ))
      }
      setStories(feedStories)
      setEnabled(res?.enabled !== false)
      if (res?.expiry_hours) setExpiryHours(res.expiry_hours)
    } catch (err) {
      setStories([])
      setError(err?.message || 'Stories could not load.')
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated, isSeller])

  useEffect(() => { load() }, [load])

  const openDemand = useCallback((demandId) => {
    setViewerIndex(null)
    nav(`/buyer-requests/${demandId}`)
  }, [nav])

  const removeStory = useCallback((storyId) => {
    setStories((prev) => prev.filter((story) => story.id !== storyId))
  }, [])

  const handleCreated = useCallback((story) => {
    setComposerOpen(false)
    setStories((prev) => [story, ...prev])
    setViewerIndex(0)
  }, [])

  if (!isAuthenticated) return null
  // Section 20: an administrator can disable Stories. Hiding the tray also
  // hides the composer, which the API would reject anyway.
  if (!enabled) return null
  if (!error && !loading && stories.length === 0 && !isBuyer) return null

  return (
    <section className="st-tray" aria-label="Buyer demand Stories">
      {error ? (
        <div className="st-tray-error" role="alert">
          <span>{error}</span>
          <button type="button" className="st-tray-retry" onClick={load}>Try again</button>
        </div>
      ) : (
        <div className="st-tray-scroll">
          {isBuyer && (
            <button type="button" className="st-tray-item" onClick={() => setComposerOpen(true)}>
              <span className="st-tray-ring st-tray-ring--create">
                {user?.avatar
                  ? <img className="st-tray-avatar" src={user.avatar} alt="" />
                  : <span className="st-tray-avatar st-tray-avatar--fallback">{initials(user?.first_name || user?.username)}</span>}
                <span className="st-tray-plus"><Plus size={13} /></span>
              </span>
              <span className="st-tray-label">Add story</span>
            </button>
          )}

          {loading && stories.length === 0 && Array.from({ length: 4 }).map((_, index) => (
            <div className="st-tray-item" key={`skeleton-${index}`} aria-hidden="true">
              <span className="st-tray-ring st-tray-ring--skeleton" />
              <span className="st-tray-label st-tray-label--skeleton" />
            </div>
          ))}

          {stories.map((story, index) => (
            <button
              type="button"
              className="st-tray-item"
              key={story.id}
              onClick={() => setViewerIndex(index)}
            >
              <span className="st-tray-ring">
                {story.creator_avatar
                  ? <img className="st-tray-avatar" src={story.creator_avatar} alt="" />
                  : <span className="st-tray-avatar st-tray-avatar--fallback">{initials(story.creator_name)}</span>}
              </span>
              <span className="st-tray-label">{story.is_mine ? 'Your story' : story.creator_name.split(' ')[0]}</span>
            </button>
          ))}
        </div>
      )}

      {composerOpen && (
        <StoryComposer
          expiryHours={expiryHours}
          onClose={() => setComposerOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {viewerIndex != null && stories.length > 0 && (
        <StoryViewer
          stories={stories}
          index={Math.min(viewerIndex, stories.length - 1)}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onRemove={removeStory}
          onOpenDemand={openDemand}
        />
      )}
    </section>
  )
}
