import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Send, ImagePlus, CheckCircle, Upload, ClipboardList, FileText, MessageSquare, BarChart3 } from 'lucide-react'
import { buyerRequestService, categoryService } from '../../services'
import { getCategoryPath } from '../../utils/categoryLabels'

const URGENCY_LEVELS = [
  { value: 'low', label: 'Low — flexible timeline' },
  { value: 'medium', label: 'Medium — within a month' },
  { value: 'high', label: 'High — within 2 weeks' },
  { value: 'urgent', label: 'Urgent — need ASAP' },
]

const NIGERIAN_STATES = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'Federal Capital Territory (Abuja)',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
]

const URGENCY_COLORS = {
  urgent: { bg: '#FEF2F2', color: '#DC2626' },
  high: { bg: '#FFF7ED', color: '#EA580C' },
  medium: { bg: '#FFFBEB', color: '#D97706' },
  low: { bg: '#F0FDF4', color: '#16A34A' },
}

const FEATURES = [
  { icon: FileText, text: 'Describe your product or service needs in detail' },
  { icon: MessageSquare, text: 'Receive quotations from verified suppliers' },
  { icon: BarChart3, text: 'Compare offers side by side' },
  { icon: CheckCircle, text: 'Choose the best seller and close the deal' },
]

const INITIAL = {
  title: '',
  description: '',
  budget: '',
  quantity: '',
  category: '',
  category_attribute_values: {},
  location: '',
  urgency: 'medium',
}

export default function CreateBuyerRequest() {
  const nav = useNavigate()
  const [form, setForm] = useState(INITIAL)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)
  const [imageFiles, setImageFiles] = useState([])
  const [uploading, setUploading] = useState(false)
  const [uploadWarning, setUploadWarning] = useState(null)
  const [success, setSuccess] = useState(null)
  const [pendingReview, setPendingReview] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const timerRef = useRef(null)
  const dropRef = useRef(null)

  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [])

  useEffect(() => {
    let active = true
    categoryService.list().then((res) => {
      if (!active) return
      setCategories(Array.isArray(res) ? res : res?.results ?? [])
    }).catch((err) => {
      if (!active) return
      setCategoryError(err instanceof Error ? err.message : 'Could not load categories. Please try again.')
    })
    return () => { active = false }
  }, [])

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))

  const handleImageChange = (e) => {
    const newFiles = Array.from(e.target.files)
    setImageFiles((prev) => [...prev, ...newFiles])
  }

  const removeImage = (index) => {
    setImageFiles((prev) => prev.filter((_, i) => i !== index))
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'))
    if (files.length > 0) setImageFiles((prev) => [...prev, ...files])
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true); setError(null); setUploadWarning(null)
    try {
      const created = await buyerRequestService.create({
        ...form,
        category: form.category ? Number(form.category) : undefined,
        quantity: form.quantity ? Number(form.quantity) : undefined,
      })
      // The demand itself is created — let the user know immediately,
      // even if image uploads fail afterwards.
      setSuccess(created.id)
      setPendingReview(created?.moderation_status === 'pending_review')
      setLoading(false)
      if (imageFiles.length > 0) {
        setUploading(true)
        const results = await Promise.allSettled(imageFiles.map((file) => {
          const fd = new FormData()
          fd.append('image', file)
          return buyerRequestService.uploadImage(created.id, fd)
        }))
        setUploading(false)
        const failed = results.filter((r) => r.status === 'rejected').length
        if (failed > 0) {
          setUploadWarning(
            `${failed} of ${imageFiles.length} image${failed > 1 ? 's' : ''} could not be uploaded. You can add them from your request page.`
          )
        }
      }
      timerRef.current = setTimeout(() => nav(`/buyer-requests/${created.id}`), 2500)
    } catch (err) {
      setError(err.message ?? 'Failed to create request')
      setLoading(false); setUploading(false)
    }
  }

  const busy = loading || uploading || !!success
  const descLen = form.description.length
  const selectedCategory = categories.find((category) => String(category.id) === String(form.category))
  const categoryAttributes = selectedCategory?.attributes ?? []

  const updateCategory = (event) => {
    setForm((prev) => ({
      ...prev,
      category: event.target.value,
      category_attribute_values: {},
    }))
  }

  const updateAttribute = (key, value) => {
    setForm((prev) => ({
      ...prev,
      category_attribute_values: { ...prev.category_attribute_values, [key]: value },
    }))
  }

  return (
    <div className="page-left">
      <div className="brc-layout">

        <aside className="brc-info">
          <div className="brc-info-inner">
            <button className="brc-info-back" onClick={() => nav('/buyer-requests')} type="button" aria-label="Back to requests">
              <ArrowLeft size={16} strokeWidth={2.5} />
            </button>

            <div className="brc-info-icon">
              <ClipboardList size={36} strokeWidth={1.5} />
            </div>

            <h1 className="brc-info-title">Create Buyer Request</h1>
            <p className="brc-info-desc">
              Tell suppliers what you need and let them compete to offer you the best price and service.
            </p>

            <hr className="brc-info-divider" />

            <div className="brc-info-features">
              {FEATURES.map((f, i) => (
                <div key={i} className="brc-info-feature">
                  <span className="brc-info-feature-icon">
                    <f.icon size={15} strokeWidth={2.5} />
                  </span>
                  <span className="brc-info-feature-text">{f.text}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <main className="brc-form-panel">
          {error && (
            <div className="brc-alert brc-alert--error">
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="brc-alert brc-alert--success">
              <CheckCircle size={18} strokeWidth={2.5} />
              <div>
                <strong>Your request has been submitted!</strong>
                <span>
                  {pendingReview
                    ? 'It is pending review and will appear publicly once approved. Redirecting to your request…'
                    : 'Redirecting to your request…'}
                </span>
                {uploadWarning && <span className="brc-alert-warn">{uploadWarning}</span>}
              </div>
            </div>
          )}

          <form className="brc-form" onSubmit={handleSubmit} noValidate>
            <div className="brc-form-header">
              <h2 className="brc-form-heading">Request Details</h2>
              <p className="brc-form-subtitle">
                Help suppliers understand exactly what you're looking for by providing complete details.
              </p>
            </div>

            <div className="brc-section">
              <div className="brc-section-head">
                <h3 className="brc-section-title">Product Information</h3>
                <span className="brc-section-step">1 of 4</span>
              </div>
              <hr className="brc-section-divider" />

              <div className="brc-field">
                <label className="brc-label">
                  Title <span className="brc-required">*</span>
                </label>
                <input
                  className="brc-input"
                  value={form.title}
                  onChange={set('title')}
                  placeholder="e.g. Ergonomic office chair – mesh back, adjustable arms"
                  required
                />
              </div>

              <div className="brc-field">
                <label className="brc-label">Description</label>
                <textarea
                  className="brc-textarea"
                  value={form.description}
                  onChange={set('description')}
                  rows={4}
                  placeholder="Describe what you're looking for in detail — specifications, quantity breakdown, quality requirements, delivery expectations…"
                />
                <span className="brc-char-count">{descLen} characters</span>
              </div>
            </div>

            <div className="brc-section">
              <div className="brc-section-head">
                <h3 className="brc-section-title">Budget &amp; Category</h3>
                <span className="brc-section-step">2 of 4</span>
              </div>
              <hr className="brc-section-divider" />

              <div className="brc-row">
                <div className="brc-field">
                  <label className="brc-label">
                    Budget <span className="brc-required">*</span>
                  </label>
                  <div className="brc-input-group">
                    <span className="brc-input-prefix">₦</span>
                    <input
                      className="brc-input brc-input--prefixed"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={form.budget}
                      onChange={set('budget')}
                      placeholder="500.00"
                      required
                    />
                  </div>
                </div>
                <div className="brc-field">
                  <label className="brc-label">Quantity</label>
                  <input
                    className="brc-input"
                    type="number"
                    min="1"
                    value={form.quantity}
                    onChange={set('quantity')}
                    placeholder="1"
                  />
                </div>
              </div>

              <div className="brc-field">
                <label className="brc-label">Category</label>
                <select className="brc-select" value={form.category} onChange={updateCategory}>
                  <option value="">— Select a category —</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{getCategoryPath(c, categories)}</option>
                  ))}
                </select>
                {categoryError && <div className="auth-error" role="alert">{categoryError}</div>}
              </div>
              {categoryAttributes.map((attribute) => {
                const value = form.category_attribute_values[attribute.key]
                return (
                  <div className="brc-field" key={attribute.key}>
                    <label className="brc-label">
                      {attribute.name}{attribute.is_required && <span className="brc-required"> *</span>}
                    </label>
                    {attribute.data_type === 'select' || attribute.data_type === 'boolean' ? (
                      <select
                        className="brc-select"
                        value={value ?? ''}
                        required={attribute.is_required}
                        onChange={(event) => updateAttribute(attribute.key, attribute.data_type === 'boolean'
                          ? event.target.value === '' ? '' : event.target.value === 'true'
                          : event.target.value)}
                      >
                        <option value="">— Select —</option>
                        {(attribute.data_type === 'boolean' ? ['true', 'false'] : attribute.options).map((option) => (
                          <option key={option} value={option}>{attribute.data_type === 'boolean' ? option === 'true' ? 'Yes' : 'No' : option}</option>
                        ))}
                      </select>
                    ) : attribute.data_type === 'multiselect' ? (
                      <div className="brc-category-options">
                        {attribute.options.map((option) => (
                          <label key={option} className="brc-category-option">
                            <input
                              type="checkbox"
                              checked={(value ?? []).includes(option)}
                              onChange={(event) => updateAttribute(
                                attribute.key,
                                event.target.checked
                                  ? [...(value ?? []), option]
                                  : (value ?? []).filter((item) => item !== option),
                              )}
                            />
                            {option}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <input
                        className="brc-input"
                        type={attribute.data_type === 'number' ? 'number' : 'text'}
                        value={value ?? ''}
                        required={attribute.is_required}
                        onChange={(event) => updateAttribute(
                          attribute.key,
                          attribute.data_type === 'number' && event.target.value !== ''
                            ? Number(event.target.value)
                            : event.target.value,
                        )}
                      />
                    )}
                    {attribute.help_text && <span className="brc-char-count">{attribute.help_text}</span>}
                  </div>
                )
              })}
            </div>

            <div className="brc-section">
              <div className="brc-section-head">
                <h3 className="brc-section-title">Delivery &amp; Timeline</h3>
                <span className="brc-section-step">3 of 4</span>
              </div>
              <hr className="brc-section-divider" />

              <div className="brc-row">
                <div className="brc-field">
                  <label className="brc-label" htmlFor="brc-location">Location</label>
                  <select
                    id="brc-location"
                    className="brc-select"
                    value={form.location}
                    onChange={set('location')}
                  >
                    <option value="">— Select a Nigerian state —</option>
                    {NIGERIAN_STATES.map((state) => (
                      <option key={state} value={state}>{state}</option>
                    ))}
                  </select>
                </div>
                <div className="brc-field">
                  <label className="brc-label">Urgency</label>
                  <select
                    className="brc-select"
                    value={form.urgency}
                    onChange={set('urgency')}
                    style={{
                      borderColor: URGENCY_COLORS[form.urgency]?.color,
                      background: URGENCY_COLORS[form.urgency]?.bg,
                      color: URGENCY_COLORS[form.urgency]?.color,
                      fontWeight: 600,
                    }}
                  >
                    {URGENCY_LEVELS.map((u) => (
                      <option key={u.value} value={u.value}>{u.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="brc-section">
              <div className="brc-section-head">
                <h3 className="brc-section-title">Attachments</h3>
                <span className="brc-section-step">4 of 4</span>
              </div>
              <hr className="brc-section-divider" />

              <div
                ref={dropRef}
                className={`brc-upload-zone ${dragOver ? 'brc-upload-zone--drag' : ''}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => document.getElementById('brc-image-input').click()}
              >
                {dragOver ? (
                  <Upload size={32} strokeWidth={1.5} />
                ) : (
                  <ImagePlus size={32} strokeWidth={1.5} />
                )}
                <span className="brc-upload-text">
                  {dragOver ? 'Drop images here' : 'Drop images here or click to browse'}
                </span>
                <span className="brc-upload-hint">PNG, JPG up to 5MB each</span>
              </div>
              <input
                id="brc-image-input"
                type="file"
                accept="image/*"
                multiple
                onChange={handleImageChange}
                style={{ display: 'none' }}
              />
              {imageFiles.length > 0 && (
                <div className="brc-preview-grid">
                  {imageFiles.map((file, i) => (
                    <div key={i} className="brc-preview-item">
                      <img src={URL.createObjectURL(file)} alt="" />
                      <button
                        type="button"
                        className="brc-preview-remove"
                        onClick={() => removeImage(i)}
                      >
                        &times;
                      </button>
                      <span className="brc-preview-name">{file.name}</span>
                    </div>
                  ))}
                  <div className="brc-preview-add" onClick={() => document.getElementById('brc-image-input').click()}>
                    <ImagePlus size={20} strokeWidth={1.5} />
                    <span>Add more</span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="brc-submit-btn"
              disabled={busy}
            >
              {success ? (
                <>
                  <CheckCircle size={16} strokeWidth={2.5} /> Submitted Successfully
                </>
              ) : busy ? (
                <>
                  <span className="brc-spinner" />
                  {uploading ? 'Uploading images…' : 'Posting…'}
                </>
              ) : (
                <>
                  <Send size={15} strokeWidth={2.5} /> Post Request
                </>
              )}
            </button>
          </form>
        </main>

      </div>
    </div>
  )
}
