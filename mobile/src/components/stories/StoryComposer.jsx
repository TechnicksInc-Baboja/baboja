import { useCallback, useEffect, useMemo, useState } from 'react'
import { Feather } from '@expo/vector-icons'
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import AppButton from '../forms/AppButton'
import ErrorView from '../feedback/ErrorView'
import FileSourceSheet from '../forms/FileSourceSheet'
import { fetchMyRequests } from '../../services/api/handlers'
import { createStory } from '../../services/api/stories'
import {
  absoluteMediaUrl,
  pickedFileName,
  pickedMimeType,
  resolvePickedFileSize,
} from '../../services/api/uploads'
import { pickDocument, pickImage, pickVideo } from '../../utils/pickers'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography
const MAX_BODY_LENGTH = 500
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_VIDEO_BYTES = 25 * 1024 * 1024
const IMAGE_MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
}
const VIDEO_MIME_BY_EXTENSION = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
}
const STORY_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]
const MEDIA_SOURCES = [
  { key: 'camera', icon: 'camera', label: 'Take a photo' },
  { key: 'library', icon: 'image', label: 'Choose a photo' },
  { key: 'file', icon: 'upload', label: 'Upload a photo or video' },
  { key: 'video', icon: 'video', label: 'Choose a video' },
  { key: 'camera-video', icon: 'video', label: 'Record a video' },
]

function readableSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function StoryComposer({ visible, onClose, onCreated }) {
  const [demands, setDemands] = useState([])
  const [demandsLoading, setDemandsLoading] = useState(true)
  const [demandsError, setDemandsError] = useState(null)
  const [demandId, setDemandId] = useState('')
  const [demandMenuOpen, setDemandMenuOpen] = useState(false)
  const [body, setBody] = useState('')
  const [selected, setSelected] = useState(null)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const approvedDemands = useMemo(
    () => demands.filter((demand) => demand.moderation_status === 'approved'),
    [demands],
  )
  const selectedDemand = useMemo(
    () => approvedDemands.find((demand) => String(demand.id) === demandId) ?? null,
    [approvedDemands, demandId],
  )

  const loadDemands = useCallback(async () => {
    setDemandsLoading(true)
    setDemandsError(null)
    try {
      const results = await fetchMyRequests()
      const approved = results.filter((demand) => demand.moderation_status === 'approved')
      setDemands(approved)
      setDemandId((current) => (
        approved.some((demand) => String(demand.id) === current)
          ? current
          : String(approved[0]?.id ?? '')
      ))
    } catch (loadError) {
      setDemandsError(loadError?.message || 'Could not load your buyer demands.')
    } finally {
      setDemandsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!visible) return undefined
    let active = true

    fetchMyRequests()
      .then((results) => {
        if (!active) return
        const approved = results.filter((demand) => demand.moderation_status === 'approved')
        setDemands(approved)
        setDemandId(String(approved[0]?.id ?? ''))
      })
      .catch((loadError) => {
        if (active) setDemandsError(loadError?.message || 'Could not load your buyer demands.')
      })
      .finally(() => {
        if (active) setDemandsLoading(false)
      })

    return () => { active = false }
  }, [visible])

  const selectMedia = async (asset, kind) => {
    if (!asset) return
    setError(null)

    const name = pickedFileName(asset, kind === 'image' ? 'story-image' : 'story-video')
    const extension = name.split('.').pop()?.toLowerCase()
    const mimeType = pickedMimeType(asset)
    const expectedMime = kind === 'image'
      ? IMAGE_MIME_BY_EXTENSION[extension]
      : VIDEO_MIME_BY_EXTENSION[extension]

    if (!expectedMime || mimeType !== expectedMime) {
      setSelected(null)
      setError(kind === 'image'
        ? 'Choose a JPEG, PNG, WebP or GIF image.'
        : 'Choose an MP4, WebM or MOV video.')
      return
    }

    const size = await resolvePickedFileSize(asset)
    const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES
    if (size != null && size > maxBytes) {
      setSelected(null)
      setError(`${kind === 'image' ? 'Images' : 'Videos'} must be ${readableSize(maxBytes)} or smaller.`)
      return
    }

    setSelected({ asset, name, kind, mimeType, size })
  }

  const handleClose = () => {
    setSourceOpen(false)
    setDemandMenuOpen(false)
    onClose?.()
  }

  const toggleDemandMenu = () => {
    if (submitting || demandsLoading || approvedDemands.length === 0) return
    Keyboard.dismiss()
    setDemandMenuOpen((open) => !open)
  }

  const openMediaSources = () => {
    Keyboard.dismiss()
    setError(null)
    setSourceOpen(true)
  }

  const handleSource = async (source) => {
    setSourceOpen(false)
    setError(null)
    try {
      if (source === 'file') {
        const asset = await pickDocument({ type: STORY_MEDIA_TYPES })
        if (!asset) return
        const kind = pickedMimeType(asset).startsWith('video/') ? 'video' : 'image'
        await selectMedia(asset, kind)
      } else if (source === 'camera-video') {
        await selectMedia(await pickVideo({ source: 'camera' }), 'video')
      } else if (source === 'video') {
        await selectMedia(await pickVideo(), 'video')
      } else {
        await selectMedia(await pickImage({ source }), 'image')
      }
    } catch (pickerError) {
      setError(pickerError?.message || 'Could not choose Story media.')
    }
  }

  const handlePublish = async () => {
    setError(null)
    if (!demandId) {
      setError('Choose one of your approved demands for this Story.')
      return
    }
    const text = body.trim()
    if (!text && !selected) {
      setError('Add text, an image or a video to your Story.')
      return
    }

    setSubmitting(true)
    try {
      const story = await createStory({
        demandId,
        body: text,
        file: selected?.asset,
      })
      setBody('')
      setSelected(null)
      onCreated?.(story)
    } catch (publishError) {
      setError(publishError?.message || 'Could not publish your Story.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
        <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.header}>
              <View style={styles.headerIcon}>
                <Feather name="plus-circle" size={20} color={colors.primary} />
              </View>
              <View style={styles.headerCopy}>
                <Text style={styles.title}>Add a buyer Story</Text>
                <Text style={styles.subtitle}>Share an update with an approved demand.</Text>
              </View>
              <Pressable
                onPress={handleClose}
                disabled={submitting}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close Story composer"
              >
                <Feather name="x" size={20} color={colors.gray[600]} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.field}>
                <Text style={styles.label}>Linked demand</Text>
                {demandsLoading ? (
                  <View style={styles.inlineLoading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.mutedText}>Loading your demands…</Text>
                  </View>
                ) : null}
                {!demandsLoading && demandsError ? (
                  <ErrorView message={demandsError} onRetry={loadDemands} style={styles.inlineError} />
                ) : null}
                {!demandsLoading && !demandsError && approvedDemands.length === 0 ? (
                  <View style={styles.emptyDemands}>
                    <Text style={styles.mutedText}>Create an approved buyer demand before posting a Story.</Text>
                  </View>
                ) : null}
                {!demandsLoading && !demandsError && approvedDemands.length > 0 ? (
                  <>
                    <Pressable
                      onPress={toggleDemandMenu}
                      disabled={submitting}
                      style={({ pressed }) => [
                        styles.demandDropdown,
                        demandMenuOpen && styles.demandDropdownOpen,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: demandMenuOpen, disabled: submitting }}
                      accessibilityLabel={`Linked demand: ${selectedDemand?.title || 'Choose an approved demand'}`}
                    >
                      <View style={styles.demandDropdownIcon}>
                        <Feather name="file-text" size={17} color={colors.primary} />
                      </View>
                      <View style={styles.demandCopy}>
                        <Text style={styles.demandTitle} numberOfLines={1}>
                          {selectedDemand?.title || 'Choose an approved demand'}
                        </Text>
                        <Text style={styles.demandMeta} numberOfLines={1}>
                          {selectedDemand
                            ? `${selectedDemand.status_display || selectedDemand.status}${selectedDemand.location ? ` · ${selectedDemand.location}` : ''}`
                            : 'Only approved demands can be linked'}
                        </Text>
                      </View>
                      <Feather
                        name={demandMenuOpen ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.gray[500]}
                      />
                    </Pressable>

                    {demandMenuOpen ? (
                      <View style={styles.demandMenu}>
                        <View style={styles.demandMenuHeader}>
                          <Text style={styles.demandMenuTitle}>Your approved demands</Text>
                          <Text style={styles.demandMenuCount}>{approvedDemands.length}</Text>
                        </View>
                        <ScrollView
                          style={styles.demandMenuScroll}
                          nestedScrollEnabled
                          keyboardShouldPersistTaps="handled"
                        >
                          {approvedDemands.map((demand) => {
                            const checked = String(demand.id) === demandId
                            return (
                              <Pressable
                                key={demand.id}
                                onPress={() => {
                                  setDemandId(String(demand.id))
                                  setDemandMenuOpen(false)
                                }}
                                accessibilityRole="radio"
                                accessibilityState={{ checked }}
                                style={({ pressed }) => [
                                  styles.demandOption,
                                  checked && styles.demandOptionSelected,
                                  pressed && styles.pressed,
                                ]}
                              >
                                <View style={styles.demandCopy}>
                                  <Text style={styles.demandTitle} numberOfLines={2}>{demand.title}</Text>
                                  <Text style={styles.demandMeta} numberOfLines={1}>
                                    {demand.status_display || demand.status}
                                    {demand.location ? ` · ${demand.location}` : ''}
                                  </Text>
                                </View>
                                <Feather
                                  name={checked ? 'check-circle' : 'circle'}
                                  size={18}
                                  color={checked ? colors.primary : colors.gray[400]}
                                />
                              </Pressable>
                            )
                          })}
                        </ScrollView>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </View>

              <View style={styles.field}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Story text</Text>
                  <Text style={styles.charCount}>{body.length}/{MAX_BODY_LENGTH}</Text>
                </View>
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  maxLength={MAX_BODY_LENGTH}
                  multiline
                  textAlignVertical="top"
                  placeholder="Share what you need, an update or a helpful example…"
                  placeholderTextColor={colors.gray[400]}
                  style={styles.bodyInput}
                  accessibilityLabel="Story text"
                  editable={!submitting}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Photo or video</Text>
                {selected ? (
                  <View style={styles.selectedMedia}>
                    {selected.kind === 'image' ? (
                      <Image
                        source={{ uri: absoluteMediaUrl(selected.asset.uri) }}
                        style={styles.preview}
                        resizeMode="cover"
                        accessibilityLabel="Selected Story image"
                      />
                    ) : (
                      <View style={styles.videoPreview}>
                        <Feather name="video" size={30} color={colors.primary} />
                      </View>
                    )}
                    <View style={styles.selectedCopy}>
                      <Text style={styles.selectedName} numberOfLines={2}>{selected.name}</Text>
                      <Text style={styles.mutedText}>
                        {selected.size == null ? 'Size checked on upload' : readableSize(selected.size)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => setSelected(null)}
                      disabled={submitting}
                      style={styles.removeButton}
                      accessibilityRole="button"
                      accessibilityLabel="Remove selected media"
                    >
                      <Feather name="x" size={18} color={colors.gray[600]} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={openMediaSources}
                    disabled={submitting}
                    style={({ pressed }) => [styles.mediaPicker, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Upload Story photo or video"
                  >
                    <Feather name="upload" size={21} color={colors.primary} />
                    <Text style={styles.mediaPickerText}>Upload photo or video</Text>
                    <Text style={styles.mediaMeta}>Take, choose or upload · one file · 8 MB image / 25 MB video</Text>
                  </Pressable>
                )}
              </View>

              {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}

              <AppButton
                title="Publish Story"
                icon="send"
                fullWidth
                loading={submitting}
                disabled={demandsLoading || !demandId || (!body.trim() && !selected)}
                onPress={handlePublish}
              />
            </ScrollView>
          </KeyboardAvoidingView>

          <FileSourceSheet
            contained
            visible={sourceOpen}
            title="Add Story media"
            sources={MEDIA_SOURCES}
            onSelect={handleSource}
            onClose={() => setSourceOpen(false)}
          />
        </SafeAreaView>
      </Modal>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontFamily, fontSize: sizes.md, fontWeight: weights.bold, color: colors.secondary },
  subtitle: { fontFamily, fontSize: 12, color: colors.gray[500], marginTop: 2 },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  content: { padding: spacing[4], gap: spacing[4], paddingBottom: spacing[6] },
  field: { gap: spacing[2] },
  label: { fontFamily, fontSize: 13, fontWeight: weights.semibold, color: colors.secondary },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  charCount: { fontFamily, fontSize: 11, color: colors.gray[500] },
  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingVertical: spacing[2] },
  inlineError: { paddingVertical: spacing[1] },
  mutedText: { fontFamily, fontSize: 12, color: colors.gray[500], lineHeight: 18 },
  emptyDemands: {
    padding: spacing[3],
    borderRadius: radii.md,
    backgroundColor: colors.gray[50],
    borderWidth: 1,
    borderColor: colors.border,
  },
  demandDropdown: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[2],
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  demandDropdownOpen: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  demandDropdownIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  demandMenu: {
    maxHeight: 250,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  demandMenuHeader: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  demandMenuTitle: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.semibold,
    color: colors.gray[600],
  },
  demandMenuCount: {
    fontFamily,
    fontSize: 10,
    fontWeight: weights.bold,
    color: colors.primary,
  },
  demandMenuScroll: { maxHeight: 208, flexGrow: 0 },
  demandOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    marginHorizontal: spacing[2],
    marginTop: spacing[2],
  },
  demandOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  demandCopy: { flex: 1, minWidth: 0 },
  demandTitle: { fontFamily, fontSize: 13, fontWeight: weights.semibold, color: colors.secondary },
  demandMeta: { fontFamily, fontSize: 11, color: colors.gray[500], marginTop: 3 },
  bodyInput: {
    minHeight: 120,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    fontFamily,
    fontSize: sizes.sm,
    color: colors.secondary,
    lineHeight: 21,
  },
  mediaPicker: {
    minHeight: 104,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    backgroundColor: colors.gray[50],
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: spacing[3],
  },
  mediaPickerText: { fontFamily, fontSize: 13, fontWeight: weights.semibold, color: colors.secondary },
  mediaMeta: { fontFamily, fontSize: 10.5, color: colors.gray[500], textAlign: 'center' },
  selectedMedia: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[2],
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  preview: { width: 64, height: 64, borderRadius: radii.sm, backgroundColor: colors.gray[200] },
  videoPreview: {
    width: 64,
    height: 64,
    borderRadius: radii.sm,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCopy: { flex: 1, minWidth: 0 },
  selectedName: { fontFamily, fontSize: 12, fontWeight: weights.semibold, color: colors.secondary },
  removeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  errorText: { fontFamily, fontSize: 12, color: colors.danger, lineHeight: 18 },
  pressed: { opacity: 0.8 },
})
