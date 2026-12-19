import { useEffect, useState } from 'react'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { storyService } from '../../services'
import { useMyDemands } from '../../hooks/useMyDemands'

const MAX_BODY = 500

export default function StoryComposer({ expiryHours = 24, onClose, onCreated }) {
  const { demands, loading, error: demandsError, retry } = useMyDemands()
  const [demandId, setDemandId] = useState('')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!demandId && demands.length > 0) setDemandId(String(demands[0].id))
  }, [demands, demandId])

  const handleFiles = (event) => {
    setFiles(Array.from(event.target.files ?? []).slice(0, 4))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError(null)
    if (!demandId) {
      setError('Choose one of your demands for this Story.')
      return
    }
    if (!body.trim() && files.length === 0) {
      setError('Add text, an image or a short video.')
      return
    }
    const formData = new FormData()
    formData.append('demand', demandId)
    formData.append('body', body.trim())
    files.forEach((file) => formData.append('media', file))

    setSubmitting(true)
    try {
      const created = await storyService.create(formData)
      onCreated(created)
    } catch (err) {
      setError(err?.message || 'Could not publish your Story.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="st-composer" role="dialog" aria-modal="true" aria-label="Create a demand Story" onClick={(event) => event.stopPropagation()}>
        <header className="st-composer-head">
          <div>
            <h3>New demand Story</h3>
            <p>Share an update about one of your demands. Sellers can see it for {expiryHours} hours.</p>
          </div>
          <button type="button" className="st-icon-btn" onClick={onClose} aria-label="Close composer"><X size={18} /></button>
        </header>

        {loading ? (
          <p className="st-composer-loading"><Loader2 size={16} className="ex-spin" /> Loading your demands…</p>
        ) : demandsError ? (
          <div className="st-composer-empty st-composer-error-state" role="alert">
            <span>{demandsError}</span>
            <button type="button" className="br-retry-btn" onClick={retry}>Try again</button>
          </div>
        ) : demands.length === 0 ? (
          <p className="st-composer-empty">Create a buyer demand first — Stories always point at an existing demand.</p>
        ) : (
          <form className="st-composer-form" onSubmit={handleSubmit}>
            <label>
              Linked demand
              <select value={demandId} onChange={(event) => setDemandId(event.target.value)}>
                {demands.map((demand) => (
                  <option key={demand.id} value={demand.id}>
                    {demand.title} ({demand.status})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Update
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                maxLength={MAX_BODY}
                rows={4}
                placeholder="Still looking, budget updated, reviewing offers…"
              />
              <span className="st-char-count">{body.length}/{MAX_BODY}</span>
            </label>

            <label className="st-file-picker">
              <ImagePlus size={16} />
              {files.length === 0 ? 'Add a photo or a short video' : `${files.length} file(s) selected`}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                multiple
                onChange={handleFiles}
              />
            </label>

            {error && <p className="st-composer-error" role="alert">{error}</p>}

            <div className="st-composer-actions">
              <button type="button" className="br-cancel-btn" onClick={onClose} disabled={submitting}>Cancel</button>
              <button type="submit" className="auth-btn" disabled={submitting}>
                {submitting ? 'Publishing…' : 'Publish Story'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
