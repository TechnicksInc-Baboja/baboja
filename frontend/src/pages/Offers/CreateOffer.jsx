import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Send, Paperclip, FileText, X } from 'lucide-react'
import { buyerRequestService, categoryService, offersService } from '../../services'
import { getCategoryPath } from '../../utils/categoryLabels'

const ATTACHMENT_ACCEPT = [
  'image/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
].join(',')

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
])

const MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
}

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024

function attachmentMimeType(file) {
  const declared = String(file.type || '').split(';')[0].trim().toLowerCase()
  if (declared) return declared
  const extension = file.name.split('.').pop()?.toLowerCase()
  return MIME_BY_EXTENSION[extension] || ''
}

function validateAttachment(file) {
  const mime = attachmentMimeType(file)
  if (!mime.startsWith('image/') && !ALLOWED_ATTACHMENT_MIME_TYPES.has(mime)) {
    return 'Attachments must be a photo, PDF, Word document or text file.'
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return 'Attachments must be 2 MB or smaller.'
  }
  return ''
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function CreateOffer() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const buyerRequestId = params.get('buyer_request')
  const [request, setRequest] = useState(null)
  const [requestLoadError, setRequestLoadError] = useState(null)
  const [categories, setCategories] = useState([])
  const [categoryLoadError, setCategoryLoadError] = useState(null)

  const [form, setForm] = useState({
    offered_price: '',
    message: '',
    delivery_days: '',
    warranty_info: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [attachments, setAttachments] = useState([])
  const [attachmentError, setAttachmentError] = useState(null)
  const [createdOfferId, setCreatedOfferId] = useState(null)
  const attachmentInputRef = useRef(null)
  const attachmentKey = useRef(0)

  useEffect(() => {
    if (!buyerRequestId) return undefined
    let active = true
    buyerRequestService.getById(buyerRequestId).then((result) => {
      if (active) setRequest(result)
    }).catch((err) => {
      if (active) setRequestLoadError(err instanceof Error ? err.message : 'Could not load buyer request details.')
    })
    categoryService.list().then((result) => {
      if (active) setCategories(Array.isArray(result) ? result : result?.results ?? [])
    }).catch((err) => {
      if (active) setCategoryLoadError(err instanceof Error ? err.message : 'Could not load category requirements.')
    })
    return () => { active = false }
  }, [buyerRequestId])

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))

  const handleAttachmentsSelected = (event) => {
    const input = event.currentTarget
    const selectedFiles = Array.from(input.files ?? [])
    input.value = ''
    if (selectedFiles.length === 0) return

    const accepted = []
    let firstError = ''
    selectedFiles.forEach((file) => {
      const validationError = validateAttachment(file)
      if (validationError) {
        if (!firstError) firstError = validationError
        return
      }
      attachmentKey.current += 1
      accepted.push({ key: `attachment-${Date.now()}-${attachmentKey.current}`, file })
    })

    setAttachments((prev) => [...prev, ...accepted])
    setAttachmentError(firstError || null)
  }

  const removeAttachment = (key) => {
    setAttachments((prev) => prev.filter((item) => item.key !== key))
    setAttachmentError(null)
  }

  const requestCategory = categories.find((category) => String(category.id) === String(request?.category))
  const requestCategoryName = requestCategory
    ? getCategoryPath(requestCategory, categories)
    : request?.category_name
  const attributeNames = new Map((requestCategory?.attributes ?? []).map((attribute) => [attribute.key, attribute.name]))
  const requirements = Object.entries(request?.category_attribute_values ?? {})
    .filter(([, value]) => value !== '' && value !== null && value !== undefined)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!buyerRequestId) { setError('No buyer request specified'); return }
    setLoading(true); setError(null); setAttachmentError(null)
    let offerId = createdOfferId
    try {
      if (!offerId) {
        const created = await offersService.create(buyerRequestId, {
          offered_price: form.offered_price,
          message: form.message,
          delivery_days: Number(form.delivery_days),
          warranty_info: form.warranty_info || undefined,
        })
        offerId = created?.id
        if (offerId == null) {
          throw new Error('The offer was saved, but the server did not return its ID. Please reload and try again.')
        }
        setCreatedOfferId(offerId)
      }

      for (const item of attachments) {
        await offersService.uploadAttachment(offerId, item.file)
        setAttachments((prev) => prev.filter((pending) => pending.key !== item.key))
      }
      nav(`/buyer-requests/${buyerRequestId}`)
    } catch (err) {
      const message = err.message ?? 'Failed to submit offer'
      setError(
        offerId
          ? `${message} The offer itself was saved — retry to upload the remaining attachments.`
          : message
      )
    } finally { setLoading(false) }
  }

  let submitLabel = 'Submit Offer'
  if (loading) {
    submitLabel = createdOfferId
      ? 'Uploading attachments…'
      : attachments.length > 0
        ? 'Submitting offer…'
        : 'Submitting…'
  } else if (createdOfferId) {
    submitLabel = attachments.length > 0 ? 'Retry attachments' : 'Continue'
  }

  if (!buyerRequestId) {
    return (
      <div className="page-left">
        <div className="of-create-page">
          <div className="of-error">
            <p>No buyer request selected. Please navigate from a buyer request page.</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page-left">
      <div className="of-create-page">
        <button className="br-back-btn" onClick={() => nav(`/buyer-requests/${buyerRequestId}`)}>
          <ArrowLeft size={16} /> Back to request
        </button>

        <h2 className="br-page-title">Submit Offer</h2>
        <p className="br-page-subtitle">
          Provide your best price and delivery terms for this buyer request.
        </p>
        <div className="br-notice">
          You can submit up to three total offers on this demand. Withdrawal or rejection frees your active slot but still uses an attempt.
        </div>

        {requestLoadError && <div className="auth-error" role="alert">{requestLoadError}</div>}
        {request && (
          <section className="br-notice" aria-label="Buyer request requirements">
            <h3>{request.title}</h3>
            <p><strong>Category:</strong> {requestCategoryName || 'Not specified'}</p>
            {categoryLoadError && <p role="alert">{categoryLoadError}</p>}
            {requirements.length > 0 && (
              <ul>
                {requirements.map(([key, value]) => (
                  <li key={key}>
                    <strong>{attributeNames.get(key) || key.replace(/_/g, ' ')}:</strong>{' '}
                    {Array.isArray(value) ? value.join(', ') : String(value)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {error && <div className="auth-error">{error}</div>}

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="auth-field">
            <label className="auth-label" htmlFor="of-price">Offered Price *</label>
            <input className="auth-input" id="of-price" type="number" step="0.01" min="0.01"
                   value={form.offered_price} onChange={set('offered_price')}
                   placeholder="e.g. 350.00" required />
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="of-delivery">Delivery Days *</label>
            <input className="auth-input" id="of-delivery" type="number" min="1"
                   value={form.delivery_days} onChange={set('delivery_days')}
                   placeholder="e.g. 14" required />
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="of-message">Message *</label>
            <textarea className="auth-input of-textarea" id="of-message" value={form.message}
                      onChange={set('message')} rows={4} required
                      placeholder="Describe your offer, including any relevant details about your product or service…" />
          </div>

          <div className="auth-field">
            <label className="auth-label">Warranty Info (optional)</label>
            <input className="auth-input" value={form.warranty_info}
                   onChange={set('warranty_info')}
                   placeholder="e.g. 1-year manufacturer warranty" />
          </div>

          <div className="of-attachment-card">
            <div className="of-attachment-heading">
              <Paperclip size={18} />
              <div>
                <h3>Attachments (optional)</h3>
                <p>Photos, PDFs, Word documents or text files. Maximum 2 MB each.</p>
              </div>
            </div>

            <input
              ref={attachmentInputRef}
              className="of-attachment-input"
              type="file"
              accept={ATTACHMENT_ACCEPT}
              multiple
              aria-label="Offer attachments"
              onChange={handleAttachmentsSelected}
              disabled={loading}
            />
            <button
              type="button"
              className="of-attachment-picker"
              onClick={() => attachmentInputRef.current?.click()}
              disabled={loading}
            >
              <Paperclip size={15} /> Choose attachments
            </button>

            {attachmentError && <p className="of-attachment-error" role="alert">{attachmentError}</p>}

            {attachments.length > 0 && (
              <ul className="of-attachment-list">
                {attachments.map((item) => (
                  <li className="of-attachment-item" key={item.key}>
                    <FileText size={16} />
                    <span className="of-attachment-name" title={item.file.name}>{item.file.name}</span>
                    <span className="of-attachment-size">{formatFileSize(item.file.size)}</span>
                    <button
                      type="button"
                      className="of-attachment-remove"
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => removeAttachment(item.key)}
                      disabled={loading}
                    >
                      <X size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button type="submit" className="auth-btn" disabled={loading}>
            {loading ? submitLabel : <><Send size={15} /> {submitLabel}</>}
          </button>
        </form>
      </div>
    </div>
  )
}
