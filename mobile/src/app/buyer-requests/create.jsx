import { Feather } from '@expo/vector-icons'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import AppButton from '../../components/forms/AppButton'
import AppTextInput from '../../components/forms/AppTextInput'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import FileSourceSheet from '../../components/forms/FileSourceSheet'
import FormField from '../../components/forms/FormField'
import DemoNotice from '../../components/common/DemoNotice'
import PriceText from '../../components/common/PriceText'
import StatusBadge from '../../components/common/StatusBadge'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import {
  createMyRequest,
  deleteRequestImage,
  fetchCategories,
  fetchRequestById,
  updateMyRequest,
  uploadRequestImage,
} from '../../services/api/handlers'
import { colors, layout, radii, spacing, typography } from '../../theme'
import { pickImage } from '../../utils/pickers'
import { URGENCY_OPTIONS, validateBuyerRequest } from '../../utils/validation'

const { fontFamily, sizes, weights } = typography

const PHOTO_SOURCES = [
  { key: 'camera', icon: 'camera', label: 'Take a photo' },
  { key: 'library', icon: 'image', label: 'Choose from library' },
]

function getCategoryAncestors(category, categories) {
  const byId = new Map(categories.map((item) => [String(item.id), item]))
  const ancestors = []
  let current = category?.parent ? byId.get(String(category.parent)) : null
  while (current) {
    ancestors.unshift(String(current.id))
    current = current.parent ? byId.get(String(current.parent)) : null
  }
  return ancestors
}

function getCategoryLabel(category, categories) {
  if (!category) return ''
  const byId = new Map(categories.map((item) => [String(item.id), item]))
  const path = [category.name]
  let current = category.parent ? byId.get(String(category.parent)) : null
  while (current) {
    path.unshift(current.name)
    current = current.parent ? byId.get(String(current.parent)) : null
  }
  return path.join(' / ')
}

const INITIAL_FORM = {
  title: '',
  description: '',
  budget: '',
  quantity: '',
  category: '',
  category_attribute_values: {},
  location: '',
  urgency: 'medium',
}

/**
 * New Demand / Edit Request
 *
 * Create and edit a buyer request, mirroring the website's CreateBuyerRequest
 * form and the owner edit flow in BuyerRequestDetail. Editing reuses the same
 * form (only for open requests, like the backend `BuyerRequestDetailView`).
 *
 * A "Preview Request" step is shown before any submit. Saving posts to the
 * API: `createMyRequest` publishes a new demand and `updateMyRequest` patches
 * an existing one.
 *
 * Photos are chosen locally and uploaded after the request exists
 * (`POST /buyer-requests/{id}/images/` requires an id), so a failed creation
 * never leaves orphan files. Successful uploads are removed from the staged
 * list, which means re-tapping the submit button retries only what is left.
 * Existing photos can be deleted (owner only) while the request is open.
 */
export default function CreateBuyerRequestScreen() {
  const { id } = useLocalSearchParams()
  const { user } = useSession()
  const isEdit = Boolean(id)

  const [form, setForm] = useState(INITIAL_FORM)
  const [categories, setCategories] = useState([])
  const [categoryPath, setCategoryPath] = useState([])
  const [images, setImages] = useState([])
  const [pendingImages, setPendingImages] = useState([])
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [createdId, setCreatedId] = useState(null)
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(isEdit)
  const [notFound, setNotFound] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [editBlocked, setEditBlocked] = useState(false)

  useEffect(() => {
    fetchCategories()
      .then((list) => setCategories(list))
      .catch(() => setCategories([]))
  }, [])

  useEffect(() => {
    if (!isEdit) return
    Promise.all([fetchRequestById(id), fetchCategories()])
      .then(([request, categoryList]) => {
        if (String(request.buyer_id) !== String(user?.id)) {
          setNotFound(true)
          return
        }
        const selected = categoryList.find(
          (category) => String(category.id) === String(request.category) || category.name === request.category_name
        )
        setCategoryPath(getCategoryAncestors(selected, categoryList))
        setForm({
          title: request.title ?? '',
          description: request.description ?? '',
          budget: request.budget ?? '',
          quantity: request.quantity != null ? String(request.quantity) : '',
          category: request.category != null ? String(request.category) : request.category_name ?? '',
          category_attribute_values: request.category_attribute_values ?? {},
          location: request.location ?? '',
          urgency: request.urgency ?? 'medium',
        })
        setImages((request.images ?? []).map((img) => ({ ...img })))
        if (request.status !== 'open') setEditBlocked(true)
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false))
  }, [id, isEdit, user?.id])

  const set = useCallback((field) => (value) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
  }, [])

  const selectCategory = useCallback((id) => {
    setForm((prev) => ({
      ...prev,
      category: prev.category === String(id) ? '' : String(id),
      category_attribute_values: {},
    }))
  }, [])

  const selectUrgency = useCallback((value) => {
    setForm((prev) => ({ ...prev, urgency: value }))
  }, [])

  const handlePreview = useCallback(() => {
    const { errors: validationErrors, values } = validateBuyerRequest(form)
    const nextErrors = { ...validationErrors }
    if (!values.category) nextErrors.category = 'Choose a category.'
    const category = categories.find((item) => String(item.id) === String(form.category))
    for (const attribute of category?.attributes ?? []) {
      const value = form.category_attribute_values?.[attribute.key]
      if (attribute.is_required && (value == null || value === '' || (Array.isArray(value) && value.length === 0))) {
        nextErrors[`attribute-${attribute.key}`] = 'This field is required.'
      }
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setPreviewing(false)
      return
    }
    setForm((prev) => ({ ...prev, ...values }))
    setSaveError(null)
    setPreviewing(true)
  }, [form, categories])

  const handleBackToForm = useCallback(() => {
    setPreviewing(false)
    setSaveError(null)
  }, [])

  const addPhoto = useCallback(async (source) => {
    setPhotoSheetOpen(false)
    setPhotoError(null)

    let file = null
    try {
      file = await pickImage({ source, quality: 0.8 })
    } catch (err) {
      setPhotoError(err?.message || 'The photo picker could not be opened.')
      return
    }
    if (!file) return

    setPendingImages((prev) => [
      ...prev,
      { key: `${Date.now()}-${prev.length}`, file },
    ])
  }, [])

  const removePendingPhoto = useCallback((key) => {
    setPendingImages((prev) => prev.filter((item) => item.key !== key))
  }, [])

  const removeSavedPhoto = useCallback(async () => {
    if (!removeTarget) return
    const target = removeTarget
    setRemoveTarget(null)
    setPhotoError(null)
    setPhotoBusy(true)
    try {
      await deleteRequestImage(target.id)
      setImages((prev) => prev.filter((img) => String(img.id) !== String(target.id)))
    } catch (err) {
      setPhotoError(err?.message || 'Could not remove that photo.')
    } finally {
      setPhotoBusy(false)
    }
  }, [removeTarget])

  // Uploads run one at a time so the first failure leaves the rest staged for a
  // retry instead of sending a burst the user cannot reason about.
  const uploadPendingPhotos = useCallback(async (requestId) => {
    for (const item of pendingImages) {
      await uploadRequestImage(requestId, item.file)
      removePendingPhoto(item.key)
    }
  }, [pendingImages, removePendingPhoto])

  const handleSubmit = useCallback(async () => {
    setSaving(true)
    setSaveError(null)
    const payload = {
      title: form.title,
      description: form.description,
      budget: form.budget,
      quantity: form.quantity ? Number(form.quantity) : 1,
      category: form.category,
      category_attribute_values: form.category_attribute_values,
      location: form.location,
      urgency: form.urgency,
    }
    let savedId = createdId
    try {
      if (savedId) {
        await uploadPendingPhotos(savedId)
        router.replace(`/buyer-requests/${savedId}`)
        return
      }
      if (isEdit) {
        savedId = id
        await updateMyRequest(id, payload)
      } else {
        const created = await createMyRequest(payload)
        savedId = created.id
        setCreatedId(created.id)
      }
      await uploadPendingPhotos(savedId)
      router.replace(`/buyer-requests/${savedId}`)
    } catch (err) {
      const message = err?.message ?? 'Failed to save the request. Please try again.'
      setSaveError(
        savedId
          ? `${message} The request itself was saved — tap the button again to retry the remaining photos.`
          : message
      )
      setSaving(false)
    }
  }, [form, isEdit, id, createdId, uploadPendingPhotos])

  const selectedCategory = categories.find(
    (category) => String(category.id) === String(form.category) || category.name === form.category
  )
  const currentParentId = categoryPath[categoryPath.length - 1] ?? null
  const visibleCategories = categories.filter((category) =>
    currentParentId == null
      ? category.parent == null
      : String(category.parent) === String(currentParentId)
  )

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading request…" />
      </ScreenContainer>
    )
  }

  if (notFound) {
    return (
      <ScreenContainer>
        <EmptyState icon="file-text" title="Request not found" description="This request may have been removed." />
      </ScreenContainer>
    )
  }

  return (
    <>
      <Stack.Screen options={{ title: isEdit ? 'Edit Request' : 'New Demand' }} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={layout.headerHeight}
      >
        <ScreenContainer scroll edges={['left', 'right', 'bottom']} contentContainerStyle={styles.content}>
          {previewing ? (
            <PreviewPanel
              form={form}
              images={images}
              pendingImages={pendingImages}
              isEdit={isEdit}
              submitLabel={createdId ? 'Finish' : undefined}
              onBack={handleBackToForm}
              onSubmit={handleSubmit}
              saving={saving}
              error={saveError}
            />
          ) : (
            <>
              <Text style={styles.heading}>{isEdit ? 'Update your request' : 'Request Details'}</Text>
              <Text style={styles.subheading}>
                Help suppliers understand exactly what you’re looking for by providing complete details.
              </Text>

              {editBlocked ? (
                <DemoNotice style={styles.topNotice} text="Only open requests can be edited. This request is no longer open." />
              ) : null}
              {saveError ? <ErrorView message={saveError} /> : null}

              <View style={styles.card}>
                <SectionTitle step="1 of 4" title="Product Information" />
                <AppTextInput
                  label="Title"
                  required
                  value={form.title}
                  onChangeText={set('title')}
                  placeholder="e.g. Ergonomic office chair – mesh back, adjustable arms"
                  error={errors.title}
                  autoCapitalize="sentences"
                  autoCorrect
                  disabled={editBlocked}
                />
                <AppTextInput
                  label="Description"
                  value={form.description}
                  onChangeText={set('description')}
                  placeholder="Describe what you need — specifications, quality requirements, delivery expectations…"
                  multiline
                  error={errors.description}
                  autoCapitalize="sentences"
                  autoCorrect
                  disabled={editBlocked}
                />
              </View>

              <View style={styles.card}>
                <SectionTitle step="2 of 4" title="Budget & Category" />
                <View style={styles.row}>
                  <AppTextInput
                    label="Budget"
                    required
                    value={form.budget}
                    onChangeText={set('budget')}
                    placeholder="500.00"
                    prefix="₦"
                    keyboardType="decimal-pad"
                    error={errors.budget}
                    style={styles.flex}
                    disabled={editBlocked}
                  />
                  <AppTextInput
                    label="Quantity"
                    value={form.quantity}
                    onChangeText={set('quantity')}
                    placeholder="1"
                    keyboardType="number-pad"
                    error={errors.quantity}
                    style={styles.flex}
                    disabled={editBlocked}
                  />
                </View>
                <FormField
                  label="Category"
                  required
                  error={errors.category}
                  helper="Select the closest match so sellers can find your request."
                >
                  {categories.length === 0 ? (
                    <Text style={styles.sampleLabel}>Loading categories…</Text>
                  ) : (
                    <>
                      {categoryPath.length > 0 ? (
                        <Pressable
                          onPress={() => {
                            setCategoryPath((path) => path.slice(0, -1))
                            setForm((prev) => ({ ...prev, category: '', category_attribute_values: {} }))
                          }}
                          disabled={editBlocked}
                          style={styles.categoryBack}
                        >
                          <Text style={styles.categoryBackText}>‹ Back to parent categories</Text>
                        </Pressable>
                      ) : null}
                      <View style={styles.chipWrap}>
                        {visibleCategories.map((category) => {
                          const hasChildren = categories.some(
                            (child) => String(child.parent) === String(category.id)
                          )
                          const active = String(form.category) === String(category.id) || form.category === category.name
                          return (
                            <Pressable
                              key={String(category.id)}
                              onPress={() => {
                                if (hasChildren) {
                                  setCategoryPath((path) => [...path, String(category.id)])
                                  setForm((prev) => ({ ...prev, category: '', category_attribute_values: {} }))
                                } else {
                                  selectCategory(category.id)
                                }
                              }}
                              disabled={editBlocked}
                              accessibilityRole="button"
                              accessibilityLabel={`Category ${getCategoryLabel(category, categories)}`}
                              accessibilityState={{ selected: active, disabled: editBlocked }}
                              style={({ pressed }) => [
                                styles.chip,
                                active && styles.chipActive,
                                pressed && styles.chipPressed,
                                editBlocked && styles.chipDisabled,
                              ]}
                            >
                              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                                {category.name}{hasChildren ? ' ›' : ''}
                              </Text>
                            </Pressable>
                          )
                        })}
                      </View>
                    </>
                  )}
                </FormField>
                {selectedCategory ? (
                  <Text style={styles.categorySelected}>
                    Selected: {getCategoryLabel(selectedCategory, categories)}
                  </Text>
                ) : null}
                {(selectedCategory?.attributes ?? []).map((attribute) => {
                  const value = form.category_attribute_values?.[attribute.key]
                  const error = errors[`attribute-${attribute.key}`]
                  const setAttribute = (nextValue) => {
                    setForm((prev) => ({
                      ...prev,
                      category_attribute_values: {
                        ...prev.category_attribute_values,
                        [attribute.key]: nextValue,
                      },
                    }))
                    if (error) {
                      setErrors((prev) => ({ ...prev, [`attribute-${attribute.key}`]: undefined }))
                    }
                  }
                  if (attribute.data_type === 'select' || attribute.data_type === 'multiselect' || attribute.data_type === 'boolean') {
                    const options = attribute.data_type === 'boolean'
                      ? [{ label: 'Yes', value: true }, { label: 'No', value: false }]
                      : (attribute.options ?? []).map((option) => ({ label: option, value: option }))
                    return (
                      <FormField
                        key={attribute.key}
                        label={`${attribute.name}${attribute.is_required ? ' *' : ''}`}
                        error={error}
                        helper={attribute.help_text}
                      >
                        <View style={styles.chipWrap}>
                          {options.map((option) => {
                            const active = attribute.data_type === 'multiselect'
                              ? (value ?? []).includes(option.value)
                              : value === option.value
                            return (
                              <Pressable
                                key={String(option.value)}
                                onPress={() => setAttribute(attribute.data_type === 'multiselect'
                                  ? active
                                    ? value.filter((item) => item !== option.value)
                                    : [...(value ?? []), option.value]
                                  : option.value)}
                                disabled={editBlocked}
                                style={[styles.chip, active && styles.chipActive]}
                              >
                                <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
                              </Pressable>
                            )
                          })}
                        </View>
                      </FormField>
                    )
                  }
                  return (
                    <AppTextInput
                      key={attribute.key}
                      label={`${attribute.name}${attribute.is_required ? ' *' : ''}`}
                      value={value == null ? '' : String(value)}
                      onChangeText={(text) => setAttribute(
                        attribute.data_type === 'number' && text !== '' ? Number(text) : text
                      )}
                      keyboardType={attribute.data_type === 'number' ? 'decimal-pad' : 'default'}
                      placeholder={attribute.help_text}
                      error={error}
                      disabled={editBlocked}
                    />
                  )
                })}
              </View>

              <View style={styles.card}>
                <SectionTitle step="3 of 4" title="Delivery & Timeline" />
                <AppTextInput
                  label="Location"
                  value={form.location}
                  onChangeText={set('location')}
                  placeholder="e.g. Ikeja, Lagos"
                  error={errors.location}
                  autoCapitalize="words"
                  autoCorrect
                  disabled={editBlocked}
                />
                <FormField label="Urgency" helper="How soon do you need this delivered?">
                  <View style={styles.chipWrap}>
                    {URGENCY_OPTIONS.map((u) => {
                      const active = form.urgency === u.value
                      const palette = colors.urgency[u.value]
                      return (
                        <Pressable
                          key={u.value}
                          onPress={() => selectUrgency(u.value)}
                          disabled={editBlocked}
                          accessibilityRole="button"
                          accessibilityLabel={`Urgency ${u.label}`}
                          accessibilityState={{ selected: active, disabled: editBlocked }}
                          style={({ pressed }) => [
                            styles.chip,
                            active && { backgroundColor: palette.bg, borderColor: palette.color },
                            pressed && styles.chipPressed,
                            editBlocked && styles.chipDisabled,
                          ]}
                        >
                          <Text style={[styles.chipText, active && { color: palette.color, fontWeight: weights.semibold }]}>
                            {u.label}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                </FormField>
              </View>

              <View style={styles.card}>
                <SectionTitle step="4 of 4" title="Photos" />
                <Text style={styles.subheading}>
                  Add photos of the item you need so sellers can quote accurately.
                  You can remove a photo at any time while the request is open.
                </Text>

                {photoError ? <Text style={styles.photoError}>{photoError}</Text> : null}

                {images.length + pendingImages.length > 0 ? (
                  <View style={styles.selectedImages}>
                    <Text style={styles.sampleLabel}>
                      {images.length + pendingImages.length} photo
                      {images.length + pendingImages.length === 1 ? '' : 's'}
                      {pendingImages.length > 0 ? ' (new photos upload on save)' : ''}
                    </Text>
                    <View style={styles.selectedRow}>
                      {images.map((img) => (
                        <View key={String(img.id)} style={styles.selectedItem}>
                          <Image
                            source={{ uri: img.image }}
                            style={styles.selectedThumb}
                            resizeMode="cover"
                          />
                          {editBlocked ? null : (
                            <Pressable
                              style={styles.removeBadge}
                              onPress={() => setRemoveTarget(img)}
                              accessibilityRole="button"
                              accessibilityLabel="Remove photo"
                              hitSlop={6}
                            >
                              <Feather name="x" size={12} color={colors.white} />
                            </Pressable>
                          )}
                        </View>
                      ))}
                      {pendingImages.map((item) => (
                        <View key={item.key} style={styles.selectedItem}>
                          <Image
                            source={{ uri: item.file.uri }}
                            style={styles.selectedThumb}
                            resizeMode="cover"
                          />
                          <Pressable
                            style={styles.removeBadge}
                            onPress={() => removePendingPhoto(item.key)}
                            accessibilityRole="button"
                            accessibilityLabel="Remove selected photo"
                            hitSlop={6}
                          >
                            <Feather name="x" size={12} color={colors.white} />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {editBlocked ? (
                  <Text style={styles.photoHint}>
                    Photos are locked once the request is no longer open.
                  </Text>
                ) : (
                  <AppButton
                    title={photoBusy ? 'Removing…' : 'Add photo'}
                    icon="camera"
                    variant="outline"
                    size="sm"
                    disabled={photoBusy}
                    loading={photoBusy}
                    onPress={() => {
                      setPhotoError(null)
                      setPhotoSheetOpen(true)
                    }}
                  />
                )}
              </View>

              <AppButton
                title={isEdit ? 'Preview Changes' : 'Preview Request'}
                size="lg"
                fullWidth
                icon="eye"
                onPress={handlePreview}
                disabled={editBlocked}
                style={styles.submitBtn}
              />
            </>
          )}
        </ScreenContainer>
      </KeyboardAvoidingView>

      <FileSourceSheet
        visible={photoSheetOpen}
        title="Add a photo"
        sources={PHOTO_SOURCES}
        onSelect={addPhoto}
        onClose={() => setPhotoSheetOpen(false)}
      />

      <ConfirmDialog
        visible={Boolean(removeTarget)}
        title="Remove this photo?"
        message="The photo will be deleted from this request."
        confirmLabel="Remove"
        variant="danger"
        loading={photoBusy}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={removeSavedPhoto}
      />
    </>
  )
}

function SectionTitle({ step, title }) {
  return (
    <View style={styles.sectionHead}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionStep}>{step}</Text>
    </View>
  )
}

function PreviewPanel({ form, images, pendingImages = [], isEdit, submitLabel, onBack, onSubmit, saving, error }) {
  const urgency = colors.urgency[form.urgency] ?? colors.urgency.medium
  const cat = form.category ? colors.category[form.category] : null
  const photoCount = images.length + pendingImages.length
  return (
    <View style={styles.preview}>
      <Text style={styles.heading}>Preview {isEdit ? 'Changes' : 'Your Request'}</Text>
      <DemoNotice
        style={styles.topNotice}
        text="Nothing has been posted yet. Continue to publish this request to the marketplace, or go back to change it."
      />
      {error ? <ErrorView message={error} /> : null}

      <View style={styles.card}>
        <View style={styles.previewBadges}>
          <StatusBadge label={urgency.label} bg={urgency.bg} color={urgency.color} size="md" uppercase />
          <StatusBadge label="Open" bg={colors.requestStatus.open.bg} color={colors.requestStatus.open.color} size="md" />
        </View>
        <Text style={styles.previewTitle}>{form.title || 'Untitled request'}</Text>
        {form.description ? <Text style={styles.previewDesc}>{form.description}</Text> : null}

        <View style={styles.previewMeta}>
          <View style={styles.previewMetaItem}>
            <Text style={styles.previewMetaLabel}>Budget</Text>
            <PriceText amount={form.budget || '0.00'} decimals={2} size={15} />
          </View>
          <View style={styles.previewMetaItem}>
            <Text style={styles.previewMetaLabel}>Quantity</Text>
            <Text style={styles.previewMetaValue}>{form.quantity || '1'}</Text>
          </View>
          <View style={styles.previewMetaItem}>
            <Text style={styles.previewMetaLabel}>Location</Text>
            <Text style={styles.previewMetaValue}>{form.location || '—'}</Text>
          </View>
        </View>

        <View style={styles.previewDetails}>
          <DetailRow label="Category" value={<Text style={styles.previewMetaValue}>{form.category || '—'}</Text>} badge={cat} name={form.category} />
          <DetailRow label="Urgency" value={<Text style={styles.previewMetaValue}>{urgency.label}</Text>} />
        </View>

        {photoCount > 0 ? (
          <View style={{ marginTop: spacing[2] }}>
            <Text style={styles.sampleLabel}>Photos ({photoCount})</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previewImagesRow}>
              {images.map((img) => (
                <Image key={`saved-${img.id}`} source={{ uri: img.image }} style={styles.previewImage} resizeMode="cover" />
              ))}
              {pendingImages.map((item) => (
                <Image key={item.key} source={{ uri: item.file.uri }} style={styles.previewImage} resizeMode="cover" />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <AppButton
        title={submitLabel ?? (isEdit ? 'Save Changes' : 'Post Request')}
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

function DetailRow({ label, value, badge, name }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      {badge && name ? (
        <StatusBadge label={name} bg={badge.bg} color={badge.color} size="sm" />
      ) : (
        value
      )}
    </View>
  )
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
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderBottomColor: colors.gray[100],
  },
  sectionTitle: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  sectionStep: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.semibold,
    color: colors.gray[400],
  },
  row: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  categoryBack: {
    alignSelf: 'flex-start',
    marginBottom: spacing[1],
    paddingVertical: spacing[1],
  },
  categoryBackText: {
    fontFamily,
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: weights.semibold,
  },
  categorySelected: {
    fontFamily,
    fontSize: 12,
    color: colors.secondary,
    marginTop: spacing[1],
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.gray[200],
    backgroundColor: colors.white,
  },
  chipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  chipPressed: {
    opacity: 0.85,
  },
  chipDisabled: {
    opacity: 0.5,
  },
  chipText: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[700],
  },
  chipTextActive: {
    color: colors.primaryDark,
    fontWeight: weights.semibold,
  },
  sampleLabel: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.secondary,
    marginTop: 2,
  },
  selectedImages: {
    gap: spacing[1],
  },
  selectedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  selectedItem: {
    position: 'relative',
  },
  removeBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.secondary,
    borderWidth: 2,
    borderColor: colors.white,
  },
  photoError: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  photoHint: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[600],
  },
  selectedThumb: {
    width: 64,
    height: 64,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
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
    marginTop: spacing[1],
  },
  previewDesc: {
    fontFamily,
    fontSize: 13,
    lineHeight: 20,
    color: colors.gray[600],
    marginTop: 4,
  },
  previewMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[3],
    marginTop: spacing[2],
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
    marginTop: spacing[2],
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  previewImagesRow: {
    gap: spacing[1],
    paddingVertical: 2,
  },
  previewImage: {
    width: 100,
    height: 72,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
})