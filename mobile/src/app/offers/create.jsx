import { Feather } from '@expo/vector-icons'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import ConfirmDialog from '../../components/common/ConfirmDialog'
import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import PriceText from '../../components/common/PriceText'
import StatusBadge from '../../components/common/StatusBadge'
import AppButton from '../../components/forms/AppButton'
import AppTextInput from '../../components/forms/AppTextInput'
import FileSourceSheet from '../../components/forms/FileSourceSheet'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import {
  createOffer,
  deleteOfferAttachment,
  fetchCategories,
  fetchOfferById,
  fetchRequestById,
  updateOffer,
  uploadOfferAttachment,
} from '../../services/api/handlers'
import { pickedFileSize, pickedFileName, pickedMimeType, resolvePickedFileSize } from '../../services/api/uploads'
import { colors, layout, radii, spacing, typography } from '../../theme'
import { pickDocument, pickImage } from '../../utils/pickers'
import { validateOffer } from '../../utils/validation'

const { fontFamily, sizes, weights } = typography

// Mirrors the backend allow-list enforced by OfferAttachmentSerializer, so the
// picker rejects the same files the API would.
const ATTACHMENT_MIME_TYPES = [
  'image/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]

// Same 2 MB ceiling the app uses for message attachments and dispute evidence;
// checked before the offer is created so an oversized file cannot leave a
// half-finished offer behind.
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024

const INITIAL_FORM = {
  offered_price: '',
  delivery_days: '',
  message: '',
  warranty_info: '',
}

/**
 * Submit Offer / Edit Offer
 *
 * Mirrors the website's CreateOffer + OwnerOfferCard edit flow: price,
 * delivery days, message, and optional warranty info. Editing reuses the same
 * form, pending-only like the backend `OfferUpdateView`.
 *
 * A "Preview Offer" step is shown before any submit. Saving posts to the API:
 * `createOffer` submits a new offer and `updateOffer` patches a pending one.
 *
 * Attachments follow the same staged flow as request photos: chosen locally,
 * uploaded to `POST /offers/{id}/attachments/` once the offer exists, and
 * retried from the same button if an upload fails. Existing attachments can be
 * deleted while the offer is still pending.
 */
export default function SubmitOfferScreen() {
  const params = useLocalSearchParams()
  const { user } = useSession()
  const offerId = params.id != null ? String(params.id) : null
  const buyerRequestId = params.buyer_request != null ? String(params.buyer_request) : null
  const isEdit = Boolean(offerId)

  const [form, setForm] = useState(INITIAL_FORM)
  const [errors, setErrors] = useState({})
  const [request, setRequest] = useState(null)
  const [categories, setCategories] = useState([])
  const [categoryLoadError, setCategoryLoadError] = useState(null)
  const [offer, setOffer] = useState(null)
  const [loading, setLoading] = useState(Boolean(offerId || buyerRequestId))
  const [notFound, setNotFound] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [attachments, setAttachments] = useState([])
  const [pendingAttachments, setPendingAttachments] = useState([])
  const [attachSheetOpen, setAttachSheetOpen] = useState(false)
  const [attachBusy, setAttachBusy] = useState(false)
  const [attachError, setAttachError] = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [createdId, setCreatedId] = useState(null)

  useEffect(() => {
    let active = true
    fetchCategories().then((items) => {
      if (active) setCategories(items)
    }).catch((err) => {
      if (active) setCategoryLoadError(err?.message || 'Could not load category requirements.')
    })
    if (offerId) {
      fetchOfferById(offerId)
        .then((found) => {
          setOffer(found)
          setAttachments(found.attachments ?? [])
          setForm({
            offered_price: found.offered_price ?? '',
            delivery_days: found.delivery_days != null ? String(found.delivery_days) : '',
            message: found.message ?? '',
            warranty_info: found.warranty_info ?? '',
          })
          return fetchRequestById(found.buyer_request)
        })
        .then(setRequest)
        .catch(() => setNotFound(true))
        .finally(() => setLoading(false))
      return () => { active = false }
    }
    if (buyerRequestId) {
      fetchRequestById(buyerRequestId)
        .then(setRequest)
        .catch(() => setNotFound(true))
        .finally(() => setLoading(false))
    }
    return () => { active = false }
  }, [offerId, buyerRequestId])

  const set = useCallback((field) => (value) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
  }, [])

  const blockedReason = (() => {
    if (!request) return null
    if (isEdit && offer && offer.status !== 'pending') return 'Only pending offers can be edited.'
    if (isEdit && !['open', 'accepted'].includes(request.status)) {
      return 'Offers can only be edited while the buyer request is accepting decisions.'
    }
    if (!isEdit && request.status !== 'open') {
      return 'Offers can only be submitted to open buyer requests.'
    }
    if (!isEdit && request.is_public === false) return 'This listing is currently in a private negotiation.'
    if (!isEdit && String(request.buyer_id) === String(user?.id)) {
      return 'Sellers cannot offer on their own buyer requests.'
    }
    return null
  })()

  const requestCategory = categories.find((category) => (
    String(category.id) === String(request?.category)
    || category.slug === String(request?.category)
  ))
  const categoryPath = getCategoryPath(requestCategory, categories) || request?.category_name
  const attributeNames = new Map((requestCategory?.attributes ?? []).map((attribute) => [attribute.key, attribute.name]))
  const requirements = Object.entries(request?.category_attribute_values ?? {})
    .filter(([, value]) => value !== '' && value !== null && value !== undefined)
    .map(([key, value]) => ({
      label: attributeNames.get(key) || key.replace(/_/g, ' '),
      value: Array.isArray(value) ? value.join(', ') : String(value),
    }))

  const handlePreview = useCallback(() => {
    const { errors: nextErrors, values } = validateOffer(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setPreviewing(false)
      return
    }
    setForm((prev) => ({ ...prev, ...values }))
    setSaveError(null)
    setPreviewing(true)
  }, [form])

  const handleBackToForm = useCallback(() => {
    setPreviewing(false)
    setSaveError(null)
  }, [])

  const addAttachment = useCallback(async (source) => {
    setAttachSheetOpen(false)
    setAttachError(null)

    let file = null
    try {
      file = source === 'file'
        ? await pickDocument({ type: ATTACHMENT_MIME_TYPES })
        : await pickImage({ source, quality: 0.8 })
    } catch (err) {
      setAttachError(err?.message || 'The file picker could not be opened.')
      return
    }
    if (!file) return

    const mime = pickedMimeType(file)
    const allowed = ATTACHMENT_MIME_TYPES.some((pattern) =>
      pattern.endsWith('/*')
        ? mime.startsWith(pattern.slice(0, -1))
        : mime === pattern
    )
    if (!allowed) {
      setAttachError('Attachments must be a photo, PDF, Word document or text file.')
      return
    }

    const size = await resolvePickedFileSize(file)
    if (size != null && size > MAX_ATTACHMENT_BYTES) {
      setAttachError('Attachments must be 2 MB or smaller.')
      return
    }

    setPendingAttachments((prev) => [
      ...prev,
      { key: `${Date.now()}-${prev.length}`, file: size != null ? { ...file, fileSize: size } : file },
    ])
  }, [])

  const removePendingAttachment = useCallback((key) => {
    setPendingAttachments((prev) => prev.filter((item) => item.key !== key))
  }, [])

  const removeSavedAttachment = useCallback(async () => {
    if (!removeTarget) return
    const target = removeTarget
    setRemoveTarget(null)
    setAttachError(null)
    setAttachBusy(true)
    try {
      await deleteOfferAttachment(target.id)
      setAttachments((prev) => prev.filter((item) => String(item.id) !== String(target.id)))
    } catch (err) {
      setAttachError(err?.message || 'Could not remove that attachment.')
    } finally {
      setAttachBusy(false)
    }
  }, [removeTarget])

  const uploadPendingAttachments = useCallback(async (offerKey) => {
    for (const item of pendingAttachments) {
      await uploadOfferAttachment(offerKey, item.file)
      removePendingAttachment(item.key)
    }
  }, [pendingAttachments, removePendingAttachment])

  const handleSubmit = useCallback(async () => {
    setSaving(true)
    setSaveError(null)
    const payload = {
      offered_price: form.offered_price,
      delivery_days: Number(form.delivery_days),
      message: form.message,
      warranty_info: form.warranty_info,
    }
    let savedId = createdId
    try {
      if (savedId) {
        await uploadPendingAttachments(savedId)
        router.replace(`/offers/${savedId}`)
        return
      }
      if (isEdit) {
        savedId = offerId
        await updateOffer(offerId, payload)
      } else {
        const created = await createOffer(buyerRequestId, payload)
        savedId = created.id
        setCreatedId(created.id)
      }
      await uploadPendingAttachments(savedId)
      router.replace(`/offers/${savedId}`)
    } catch (err) {
      const message = err?.message ?? 'Failed to save the offer. Please try again.'
      setSaveError(
        savedId
          ? `${message} The offer itself was saved — tap the button again to retry the remaining attachments.`
          : message
      )
      setSaving(false)
    }
  }, [form, isEdit, offerId, buyerRequestId, createdId, uploadPendingAttachments])

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading request…" />
      </ScreenContainer>
    )
  }

  if (notFound || !request) {
    return (
      <ScreenContainer>
        <EmptyState icon="file-text" title="Request not found" description="This buyer request may have been removed." />
      </ScreenContainer>
    )
  }

  return (
    <>
      <Stack.Screen options={{ title: isEdit ? 'Edit Offer' : 'Submit Offer' }} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={layout.headerHeight}
      >
        <ScreenContainer scroll edges={['left', 'right', 'bottom']} contentContainerStyle={styles.content}>
          {previewing ? (
            <PreviewPanel
              form={form}
              request={request}
              categoryPath={categoryPath}
              requirements={requirements}
              attachments={attachments}
              pendingAttachments={pendingAttachments}
              isEdit={isEdit}
              submitLabel={createdId ? 'Finish' : undefined}
              onBack={handleBackToForm}
              onSubmit={handleSubmit}
              saving={saving}
              error={saveError}
            />
          ) : (
            <>
              <Text style={styles.heading}>
                {isEdit ? 'Update your offer' : 'Submit your offer'}
              </Text>
              <Text style={styles.subheading}>
                Respond to this demand with a competitive price and clear delivery terms.
              </Text>

              {!isEdit ? (
                <DemoNotice
                  style={styles.topNotice}
                  text={`Marketplace round ${request.marketplace_round ?? 1}: ${request.seller_slots_remaining ?? '—'} of 5 seller slots remaining. You have three total attempts on this demand; withdrawal or rejection still uses an attempt.`}
                />
              ) : null}

              <View style={styles.card}>
                <View style={styles.requestHead}>
                  <Text style={styles.requestTitle} numberOfLines={2}>
                    {request.title}
                  </Text>
                  <Text style={styles.requestBuyer} numberOfLines={1}>
                    by Buyer #{request.buyer_id ?? '—'} · {request.location || '—'}
                  </Text>
                  <View style={styles.requestMeta}>
                    <PriceText amount={request.budget} size={14} />
                    <StatusBadge label={request.category_name ?? 'Other'} bg={colors.category[request.category_name]?.bg ?? colors.category.Other.bg} color={colors.category[request.category_name]?.color ?? colors.category.Other.color} size="sm" />
                  </View>
                  <Text style={styles.categoryPath}>{categoryPath || 'Category not specified'}</Text>
                  {categoryLoadError ? <Text style={styles.requirementError}>{categoryLoadError}</Text> : null}
                  {requirements.length > 0 ? (
                    <View style={styles.requirements}>
                      <Text style={styles.requirementHeading}>Requested requirements</Text>
                      {requirements.map((item) => (
                        <Text key={item.label} style={styles.requirementText}>
                          {item.label}: {item.value}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>

              {blockedReason ? (
                <DemoNotice style={styles.topNotice} text={blockedReason} />
              ) : null}
              {saveError ? <ErrorView message={saveError} /> : null}

              <View style={styles.card}>
                <View style={styles.row}>
                  <AppTextInput
                    label="Offered price"
                    required
                    value={form.offered_price}
                    onChangeText={set('offered_price')}
                    placeholder="500.00"
                    prefix="₦"
                    keyboardType="decimal-pad"
                    error={errors.offered_price}
                    style={styles.flex}
                    disabled={Boolean(blockedReason)}
                  />
                  <AppTextInput
                    label="Delivery (days)"
                    required
                    value={form.delivery_days}
                    onChangeText={set('delivery_days')}
                    placeholder="7"
                    keyboardType="number-pad"
                    error={errors.delivery_days}
                    style={styles.flex}
                    disabled={Boolean(blockedReason)}
                  />
                </View>
                <AppTextInput
                  label="Message"
                  required
                  value={form.message}
                  onChangeText={set('message')}
                  placeholder="Briefly describe what you’re offering — brand, condition, delivery, inclusions…"
                  multiline
                  error={errors.message}
                  helper="At least 10 characters so the buyer understands your offer."
                  autoCapitalize="sentences"
                  autoCorrect
                  disabled={Boolean(blockedReason)}
                />
                <AppTextInput
                  label="Warranty info (optional)"
                  value={form.warranty_info}
                  onChangeText={set('warranty_info')}
                  placeholder="e.g. 2-year manufacturer warranty included"
                  error={errors.warranty_info}
                  autoCapitalize="sentences"
                  autoCorrect
                  disabled={Boolean(blockedReason)}
                />
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionLabel}>Attachments (optional)</Text>
                <Text style={styles.hint}>
                  Photos, a PDF or a spec sheet help the buyer judge your offer.
                </Text>

                {attachError ? <Text style={styles.attachError}>{attachError}</Text> : null}

                {attachments.length === 0 && pendingAttachments.length === 0 ? (
                  <Text style={styles.hint}>No attachments yet.</Text>
                ) : (
                  <View style={styles.attachmentList}>
                    {attachments.map((item) => (
                      <View key={String(item.id)} style={styles.attachmentRow}>
                        <Feather name="file-text" size={16} color={colors.gray[500]} />
                        <Text style={styles.attachmentName} numberOfLines={1}>
                          {attachmentName(item.file)}
                        </Text>
                        {blockedReason ? null : (
                          <Pressable
                            onPress={() => setRemoveTarget(item)}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${attachmentName(item.file)}`}
                          >
                            <Feather name="x" size={16} color={colors.gray[500]} />
                          </Pressable>
                        )}
                      </View>
                    ))}
                    {pendingAttachments.map((item) => (
                      <View key={item.key} style={styles.attachmentRow}>
                        <Feather name="upload" size={16} color={colors.primary} />
                        <Text style={styles.attachmentName} numberOfLines={1}>
                          {pickedFileName(item.file)} · {formatSize(pickedFileSize(item.file))}
                        </Text>
                        <Pressable
                          onPress={() => removePendingAttachment(item.key)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Remove selected attachment"
                        >
                          <Feather name="x" size={16} color={colors.gray[500]} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                <AppButton
                  title={attachBusy ? 'Removing…' : 'Add attachment'}
                  icon="paperclip"
                  variant="outline"
                  size="sm"
                  disabled={attachBusy || Boolean(blockedReason)}
                  loading={attachBusy}
                  onPress={() => {
                    setAttachError(null)
                    setAttachSheetOpen(true)
                  }}
                />
              </View>

              <DemoNotice
                style={styles.topNotice}
                text="Nothing has been sent to the buyer yet. Continue to submit this offer, or go back to change it."
              />

              <AppButton
                title={isEdit ? 'Preview Changes' : 'Preview Offer'}
                size="lg"
                fullWidth
                icon="eye"
                onPress={handlePreview}
                disabled={Boolean(blockedReason)}
                style={styles.submitBtn}
              />
            </>
          )}
        </ScreenContainer>
      </KeyboardAvoidingView>

      <FileSourceSheet
        visible={attachSheetOpen}
        title="Add an attachment"
        onSelect={addAttachment}
        onClose={() => setAttachSheetOpen(false)}
      />

      <ConfirmDialog
        visible={Boolean(removeTarget)}
        title="Remove this attachment?"
        message="Buyers will no longer see this file on your offer."
        confirmLabel="Remove"
        variant="danger"
        loading={attachBusy}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={removeSavedAttachment}
      />
    </>
  )
}

function attachmentName(url) {
  const raw = String(url ?? '')
  const last = raw.split(/[?#]/)[0].split('/').pop() || ''
  try {
    return decodeURIComponent(last) || 'Attachment'
  } catch {
    return last || 'Attachment'
  }
}

function formatSize(bytes) {
  if (!bytes) return 'file'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function PreviewPanel({ form, request, categoryPath, requirements = [], attachments = [], pendingAttachments = [], isEdit, submitLabel, onBack, onSubmit, saving, error }) {
  const statusStyle = colors.offerStatus.pending
  const attachmentCount = attachments.length + pendingAttachments.length
  return (
    <View style={styles.preview}>
      <Text style={styles.heading}>Preview {isEdit ? 'Changes' : 'Your Offer'}</Text>
      <DemoNotice
        style={styles.topNotice}
        text="Nothing has been sent to the buyer yet. Continue to submit this offer, or go back to change it."
      />
      {error ? <ErrorView message={error} /> : null}

      <View style={styles.card}>
        <View style={styles.previewBadges}>
          <StatusBadge label={statusStyle.label} bg={statusStyle.bg} color={statusStyle.color} size="md" />
        </View>
        <Text style={styles.previewTitle}>Offer on “{request.title || 'Untitled request'}”</Text>

        <View style={styles.previewMeta}>
          <View style={styles.previewMetaItem}>
            <Text style={styles.previewMetaLabel}>Offered price</Text>
            <PriceText amount={form.offered_price || '0.00'} decimals={2} size={15} />
          </View>
          <View style={styles.previewMetaItem}>
            <Text style={styles.previewMetaLabel}>Delivery</Text>
            <Text style={styles.previewMetaValue}>
              {form.delivery_days || '—'} {form.delivery_days === '1' ? 'day' : 'days'}
            </Text>
          </View>
        </View>

        <View style={styles.previewDetails}>
          <DetailRow label="Demand category" value={categoryPath || 'Not specified'} />
          {requirements.length > 0 ? (
            <DetailRow
              label="Requested requirements"
              value={requirements.map((item) => `${item.label}: ${item.value}`).join('; ')}
            />
          ) : null}
          <DetailRow label="Message" value={form.message || '—'} />
          <DetailRow label="Warranty" value={form.warranty_info || 'Not included'} />
          {attachmentCount > 0 ? (
            <DetailRow
              label="Attachments"
              value={
                [
                  ...attachments.map((item) => attachmentName(item.file)),
                  ...pendingAttachments.map((item) => pickedFileName(item.file)),
                ].join(', ')
              }
            />
          ) : null}
        </View>
      </View>

      <AppButton
        title={submitLabel ?? (isEdit ? 'Save Changes' : 'Submit Offer')}
        size="lg"
        fullWidth
        icon="send"
        onPress={onSubmit}
        loading={saving}
        style={styles.submitBtn}
      />
      <AppButton title="Back to form" variant="ghost" fullWidth icon="edit-3" onPress={onBack} disabled={saving} />
    </View>
  )
}

function DetailRow({ label, value }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  )
}

function getCategoryPath(category, categories) {
  const byId = new Map(categories.map((item) => [String(item.id), item]))
  const path = []
  const visited = new Set()
  let current = category
  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id))
    path.unshift(current.name)
    current = current.parent ? byId.get(String(current.parent)) : null
  }
  return path.join(' / ')
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingBottom: spacing[5],
  },
  heading: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subheading: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[600],
    marginTop: 2,
    marginBottom: spacing[2],
  },
  topNotice: {
    marginTop: spacing[2],
  },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    marginBottom: spacing[2],
    gap: spacing[2],
  },
  requestHead: {
    gap: 4,
  },
  requestTitle: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.semibold,
    lineHeight: 20,
    color: colors.gray[900],
  },
  requestBuyer: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[500],
  },
  requestMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  categoryPath: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[600],
  },
  requirementError: {
    fontFamily,
    fontSize: 12,
    color: colors.danger,
  },
  requirements: {
    gap: 3,
    paddingTop: spacing[1],
  },
  requirementHeading: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  requirementText: {
    fontFamily,
    fontSize: 12,
    lineHeight: 17,
    color: colors.gray[700],
  },
  row: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  sectionLabel: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  hint: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[600],
  },
  attachError: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  attachmentList: {
    gap: spacing[1],
  },
  attachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingVertical: 6,
    paddingHorizontal: spacing[1],
    borderRadius: radii.sm,
    backgroundColor: colors.gray[50],
  },
  attachmentName: {
    flex: 1,
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[700],
  },
  submitBtn: {
    marginTop: spacing[1],
  },
  preview: {
    flex: 1,
  },
  previewBadges: {
    flexDirection: 'row',
    gap: spacing[1],
  },
  previewTitle: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  previewMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[3],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  previewMetaItem: {
    gap: 2,
    minWidth: 90,
  },
  previewMetaLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.gray[400],
  },
  previewMetaValue: {
    fontFamily,
    fontSize: 13.5,
    fontWeight: weights.medium,
    color: colors.gray[800],
  },
  previewDetails: {
    gap: spacing[1],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  detailLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.gray[400],
  },
  detailValue: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
    textAlign: 'right',
  },
})