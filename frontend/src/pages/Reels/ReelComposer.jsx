import { useEffect, useMemo, useRef, useState } from 'react'
import { Film, Loader2, X } from 'lucide-react'
import { reelsService } from '../../services'
import { useMyDemands } from '../../hooks/useMyDemands'

const MAX_CAPTION = 300
const DEFAULT_FORMATS = ['mp4', 'webm', 'mov']
const FORMAT_MIME = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }

function readableSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function probeVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.src = url
    video.onloadedmetadata = () => resolve({ url, video, durationMs: video.duration * 1000 })
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read this video. Choose an MP4, WebM or MOV file.'))
    }
  })
}

/** A poster frame extracted in the browser, so no server transcode is needed. */
async function posterFile({ video }) {
  if (!video.videoWidth) {
    await new Promise((resolve) => {
      video.onloadeddata = resolve
      video.load()
    })
  }
  const target = Math.min(0.6, (video.duration || 1) / 2)
  await new Promise((resolve) => {
    video.onseeked = resolve
    video.currentTime = target
  })
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 720 / (video.videoWidth || 720))
  canvas.width = Math.round((video.videoWidth || 720) * scale)
  canvas.height = Math.round((video.videoHeight || 1280) * scale)
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75))
  return blob ? new File([blob], 'poster.jpg', { type: 'image/jpeg' }) : null
}

export default function ReelComposer({
  maxDurationMs = 60000,
  maxVideoBytes = 50 * 1024 * 1024,
  allowedFormats = DEFAULT_FORMATS,
  isBuyer = false,
  isSeller = false,
  sellerPostFee,
  sellerReelDurationHours,
  onClose,
  onCreated,
}) {
  const formats = allowedFormats.length ? allowedFormats : DEFAULT_FORMATS
  const accept = formats.map((item) => FORMAT_MIME[item]).filter(Boolean).join(',')
  const formatLabel = formats.map((item) => item.toUpperCase()).join(', ')
  const postingFeeLabel = sellerPostFee == null
    ? null
    : Number(sellerPostFee).toLocaleString()
  const { demands: ownDemands, loading, error: demandsError, retry } = useMyDemands({
    enabled: isBuyer,
  })
  const demands = useMemo(
    () => ownDemands.filter(
      (item) => !item.moderation_status || item.moderation_status === 'approved',
    ),
    [ownDemands],
  )
  const [demandId, setDemandId] = useState('')
  const [caption, setCaption] = useState('')
  const [selected, setSelected] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const probeRef = useRef(null)

  useEffect(() => {
    if (!demandId && demands.length > 0) setDemandId(String(demands[0].id))
  }, [demands, demandId])

  useEffect(() => () => {
    if (probeRef.current?.url) URL.revokeObjectURL(probeRef.current.url)
  }, [])

  const handleFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setError(null)
    setSelected(null)
    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase()
    const mimeAllowed = !file.type || formats.some((item) => FORMAT_MIME[item] === file.type)
    if (!formats.includes(extension) || !mimeAllowed) {
      setError(`Reels need a ${formatLabel} video.`)
      return
    }
    if (file.size > maxVideoBytes) {
      setError(`Videos must be ${readableSize(maxVideoBytes)} or smaller.`)
      return
    }

    try {
      const probe = await probeVideo(file)
      if (probe.durationMs > maxDurationMs) {
        URL.revokeObjectURL(probe.url)
        setError(`Reels must be ${Math.round(maxDurationMs / 1000)} seconds or shorter.`)
        return
      }
      if (!probe.durationMs) {
        URL.revokeObjectURL(probe.url)
        setError('Could not read this video’s length. Choose a different clip.')
        return
      }
      if (probeRef.current?.url) URL.revokeObjectURL(probeRef.current.url)
      probeRef.current = probe
      setSelected({ file, durationMs: probe.durationMs })
    } catch (err) {
      setError(err?.message || 'Could not read this video.')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError(null)
    if (isBuyer && !demandId) {
      setError('Choose one of your demands for this Reel.')
      return
    }
    if (!selected) {
      setError('Choose a video for this Reel.')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      if (isBuyer) formData.append('demand', demandId)
      formData.append('caption', caption.trim())
      formData.append('duration_ms', String(Math.round(selected.durationMs)))
      formData.append('video', selected.file)

      const created = await reelsService.create(formData)

      try {
        const poster = probeRef.current ? await posterFile(probeRef.current) : null
        if (poster) {
          const thumb = new FormData()
          thumb.append('thumbnail', poster)
          await reelsService.thumbnail(created.id, thumb)
        }
      } catch {
        // The Reel publishes without a poster; the feed shows a placeholder.
      }

      onCreated(created)
    } catch (err) {
      setError(err?.message || 'Could not publish your Reel.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="rl-composer"
        role="dialog"
        aria-modal="true"
        aria-label={isBuyer ? 'Create a demand Reel' : 'Create a seller showcase Reel'}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="rl-composer-head">
          <div>
            <h3>{isBuyer ? 'New demand Reel' : 'New seller showcase'}</h3>
            <p>
              {isBuyer
                ? 'Show sellers exactly what you need. Your Reel links to an approved demand.'
                : postingFeeLabel == null || sellerReelDurationHours == null
                  ? 'Current seller Reel pricing is unavailable. Refresh and try again.'
                  : `Show buyers what you offer. The ₦${postingFeeLabel} fee is paid from your wallet and the Reel stays visible for ${sellerReelDurationHours} hours.`}
            </p>
          </div>
          <button type="button" className="st-icon-btn" onClick={onClose} aria-label="Close composer">
            <X size={18} />
          </button>
        </header>

        {isBuyer && loading ? (
          <p className="rl-composer-note"><Loader2 size={16} className="ex-spin" /> Loading your demands…</p>
        ) : isBuyer && demandsError ? (
          <div className="rl-composer-note rl-composer-error-state" role="alert">
            <span>{demandsError}</span>
            <button type="button" className="br-retry-btn" onClick={retry}>Try again</button>
          </div>
        ) : isBuyer && demands.length === 0 ? (
          <p className="rl-composer-note">
            Create a buyer demand first — Reels always explain an existing, approved demand.
          </p>
        ) : (
          <form className="rl-composer-form" onSubmit={handleSubmit}>
            {isBuyer ? (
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
            ) : null}

            <label>
              Caption
              <textarea
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
                maxLength={MAX_CAPTION}
                rows={3}
                placeholder={isBuyer
                  ? 'Explain the size, quantity, quality or example you need…'
                  : 'Showcase your products, services, or business…'}
              />
              <span className="rl-char-count">{caption.length}/{MAX_CAPTION}</span>
            </label>

            <label className="rl-file-picker">
              <Film size={16} />
              {selected
                ? `${selected.file.name} · ${Math.round(selected.durationMs / 1000)}s · ${readableSize(selected.file.size)}`
                : `Add a video up to ${Math.round(maxDurationMs / 1000)} seconds and ${readableSize(maxVideoBytes)}`}
              <input
                type="file"
                accept={accept}
                onChange={handleFile}
              />
            </label>

            {error ? <p className="rl-composer-error" role="alert">{error}</p> : null}

            <div className="rl-composer-actions">
              <button type="button" className="br-cancel-btn" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="auth-btn"
                disabled={
                  submitting
                  || (isBuyer && !demandId)
                  || (isSeller && !isBuyer && (
                    postingFeeLabel == null || sellerReelDurationHours == null
                  ))
                }
              >
                {submitting
                  ? 'Publishing…'
                  : isSeller && !isBuyer
                    ? postingFeeLabel == null
                      ? 'Pricing unavailable'
                      : `Publish Reel · ₦${postingFeeLabel}`
                    : 'Publish Reel'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
