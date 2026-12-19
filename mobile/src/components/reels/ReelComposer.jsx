import { useCallback, useEffect, useMemo, useState } from 'react'
import { Feather } from '@expo/vector-icons'
import {
  ActivityIndicator,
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
import { fetchMyRequests } from '../../services/api/handlers'
import { createReel } from '../../services/api/reels'
import { pickedFileName, pickedFileSize, pickedMimeType, resolvePickedFileSize } from '../../services/api/uploads'
import { pickVideo } from '../../utils/pickers'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography
const MAX_CAPTION_LENGTH = 300
const DEFAULT_FORMATS = ['mp4', 'webm', 'mov']
const FORMAT_MIME = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
}

function readableSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function ReelComposer({
  limits,
  isBuyer = false,
  isSeller = false,
  sellerPostFee,
  sellerReelDurationHours,
  onClose,
  onCreated,
}) {
  const maxDurationMs = limits?.maxDurationMs ?? 60000
  const maxVideoBytes = limits?.maxVideoBytes ?? 50 * 1024 * 1024
  const formats = limits?.allowedFormats?.length ? limits.allowedFormats : DEFAULT_FORMATS
  const postingFeeLabel = sellerPostFee == null
    ? null
    : Number(sellerPostFee).toLocaleString()
  const [demands, setDemands] = useState([])
  const [demandsLoading, setDemandsLoading] = useState(isBuyer)
  const [demandsError, setDemandsError] = useState(null)
  const [demandId, setDemandId] = useState('')
  const [caption, setCaption] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const approvedDemands = useMemo(
    () => demands.filter((demand) => (
      !demand.moderation_status || demand.moderation_status === 'approved'
    )),
    [demands],
  )

  const loadDemands = useCallback(async () => {
    setDemandsLoading(true)
    setDemandsError(null)
    try {
      const results = await fetchMyRequests()
      setDemands(results)
      setDemandId((current) => (
        results.some((item) => String(item.id) === current)
          ? current
          : String(results.find((item) => (
            !item.moderation_status || item.moderation_status === 'approved'
          ))?.id ?? '')
      ))
    } catch (loadError) {
      setDemandsError(loadError?.message || 'Could not load your buyer demands.')
    } finally {
      setDemandsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!isBuyer) {
      return () => { active = false }
    }

    fetchMyRequests()
      .then((results) => {
        if (!active) return
        setDemands(results)
        setDemandId(String(results.find((item) => (
          !item.moderation_status || item.moderation_status === 'approved'
        ))?.id ?? ''))
      })
      .catch((loadError) => {
        if (active) setDemandsError(loadError?.message || 'Could not load your buyer demands.')
      })
      .finally(() => {
        if (active) setDemandsLoading(false)
      })
    return () => { active = false }
  }, [isBuyer])

  const selectVideo = async () => {
    setError(null)
    try {
      const asset = await pickVideo({
        maxDurationSeconds: Math.ceil(maxDurationMs / 1000),
      })
      if (!asset) return

      const name = pickedFileName(asset, 'reel')
      const extension = name.split('.').pop()?.toLowerCase()
      const mimeType = pickedMimeType(asset)
      if (!formats.includes(extension) || (mimeType.startsWith('video/') && FORMAT_MIME[extension] !== mimeType)) {
        setSelected(null)
        setError(`Reels need a ${formats.map((format) => format.toUpperCase()).join(', ')} video.`)
        return
      }

      const durationMs = Number(asset.duration)
      if (!Number.isFinite(durationMs) || durationMs < 1000) {
        setSelected(null)
        setError('Could not read this video’s length. Choose a different clip.')
        return
      }
      if (durationMs > maxDurationMs) {
        setSelected(null)
        setError(`Reels must be ${Math.round(maxDurationMs / 1000)} seconds or shorter.`)
        return
      }

      const size = await resolvePickedFileSize(asset)
      if (size != null && size > maxVideoBytes) {
        setSelected(null)
        setError(`Videos must be ${readableSize(maxVideoBytes)} or smaller.`)
        return
      }
      setSelected({ asset, name, size: size ?? pickedFileSize(asset), durationMs })
    } catch (pickerError) {
      setError(pickerError?.message || 'Could not choose this video.')
    }
  }

  const handlePublish = async () => {
    setError(null)
    if (isBuyer && !demandId) {
      setError('Choose one of your approved demands for this Reel.')
      return
    }
    if (!selected) {
      setError('Choose a video for this Reel.')
      return
    }

    setSubmitting(true)
    try {
      await createReel(selected.asset, {
        demandId: isBuyer ? demandId : undefined,
        caption: caption.trim(),
        durationMs: selected.durationMs,
      })
      setCaption('')
      setSelected(null)
      onCreated?.()
    } catch (publishError) {
      setError(publishError?.message || 'Could not publish your Reel.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Feather name="film" size={19} color={colors.primary} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>
                {isBuyer ? 'New demand Reel' : 'New seller showcase'}
              </Text>
              <Text style={styles.subtitle}>
                {isBuyer
                  ? 'Show sellers what you need in a short video.'
                  : postingFeeLabel == null || sellerReelDurationHours == null
                    ? 'Current seller Reel pricing is unavailable. Refresh and try again.'
                    : `Show buyers what you offer. ₦${postingFeeLabel} from your wallet keeps this Reel visible for ${sellerReelDurationHours} hours.`}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              disabled={submitting}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel="Close Reel composer"
            >
              <Feather name="x" size={20} color={colors.gray[600]} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.infoCard}>
              <Feather name="info" size={16} color={colors.primary} />
              <Text style={styles.infoText}>
                {isBuyer
                  ? 'Reels explain one of your existing, approved demands. They stop appearing in seller feeds when the demand closes.'
                  : postingFeeLabel == null || sellerReelDurationHours == null
                    ? 'Seller showcase pricing is unavailable until current Reel settings load.'
                    : `Seller showcase Reels do not need a buyer demand. They appear in buyer feeds for ${sellerReelDurationHours} hours after the ₦${postingFeeLabel} posting fee is paid.`}
              </Text>
            </View>

            {isBuyer && (
              <View style={styles.field}>
                <Text style={styles.label}>Linked demand</Text>
                {demandsLoading && (
                  <View style={styles.inlineLoading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.mutedText}>Loading your demands…</Text>
                  </View>
                )}
                {!demandsLoading && demandsError && (
                  <ErrorView message={demandsError} onRetry={loadDemands} style={styles.inlineError} />
                )}
                {!demandsLoading && !demandsError && approvedDemands.length === 0 && (
                  <View style={styles.emptyDemands}>
                    <Text style={styles.mutedText}>Create an approved buyer demand before posting a Reel.</Text>
                  </View>
                )}
                {!demandsLoading && !demandsError && approvedDemands.length > 0 && (
                  <View style={styles.demandList}>
                    {approvedDemands.map((demand) => {
                      const selectedDemand = String(demand.id) === demandId
                      return (
                        <Pressable
                          key={demand.id}
                          onPress={() => setDemandId(String(demand.id))}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selectedDemand }}
                          style={[styles.demandOption, selectedDemand && styles.demandOptionSelected]}
                        >
                          <View style={styles.demandOptionCopy}>
                            <Text style={styles.demandOptionTitle} numberOfLines={2}>{demand.title}</Text>
                            <Text style={styles.demandOptionMeta} numberOfLines={1}>
                              {demand.status_display || demand.status}
                              {demand.location ? ` · ${demand.location}` : ''}
                            </Text>
                          </View>
                          <Feather
                            name={selectedDemand ? 'check-circle' : 'circle'}
                            size={18}
                            color={selectedDemand ? colors.primary : colors.gray[400]}
                          />
                        </Pressable>
                      )
                    })}
                  </View>
                )}
              </View>
            )}

            <View style={styles.field}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Caption</Text>
                <Text style={styles.charCount}>{caption.length}/{MAX_CAPTION_LENGTH}</Text>
              </View>
              <TextInput
                value={caption}
                onChangeText={setCaption}
                maxLength={MAX_CAPTION_LENGTH}
                multiline
                textAlignVertical="top"
                placeholder={isBuyer
                  ? 'Explain the size, quantity, quality or example you need…'
                  : 'Showcase your products, services, or business…'}
                placeholderTextColor={colors.gray[400]}
                style={styles.captionInput}
                accessibilityLabel="Reel caption"
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Video</Text>
              <Pressable
                onPress={selectVideo}
                disabled={submitting}
                accessibilityRole="button"
                style={({ pressed }) => [styles.videoPicker, pressed && styles.pressed]}
              >
                <View style={styles.videoIcon}>
                  <Feather name="video" size={19} color={colors.primary} />
                </View>
                <View style={styles.videoCopy}>
                  <Text style={styles.videoTitle} numberOfLines={2}>
                    {selected ? selected.name : 'Choose a video'}
                  </Text>
                  <Text style={styles.videoMeta}>
                    {selected
                      ? `${Math.round(selected.durationMs / 1000)}s · ${selected.size == null ? 'Size checked on upload' : readableSize(selected.size)}`
                      : `Up to ${Math.round(maxDurationMs / 1000)} seconds · ${readableSize(maxVideoBytes)} max`}
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.gray[400]} />
              </Pressable>
            </View>

            {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}

            <AppButton
              title={isSeller && !isBuyer
                ? postingFeeLabel == null
                  ? 'Pricing unavailable'
                  : `Publish Reel · ₦${postingFeeLabel}`
                : 'Publish Reel'}
              icon="upload"
              onPress={handlePublish}
              disabled={
                !selected
                || (isBuyer && (!demandId || approvedDemands.length === 0))
                || (isSeller && !isBuyer && (
                  postingFeeLabel == null || sellerReelDurationHours == null
                ))
              }
              loading={submitting}
              fullWidth
              style={styles.publishButton}
            />
            <Text style={styles.footnote}>Allowed formats: {formats.map((format) => format.toUpperCase()).join(', ')}</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.gray[50],
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2],
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    marginTop: 3,
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  closeButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: colors.gray[50],
  },
  content: {
    padding: spacing[2],
    gap: spacing[2],
    paddingBottom: spacing[5],
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#F3CCB9',
    backgroundColor: colors.primaryLight,
  },
  infoText: {
    flex: 1,
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.gray[700],
  },
  field: {
    gap: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  charCount: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
  },
  demandList: {
    gap: 8,
  },
  demandOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  demandOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  demandOptionCopy: {
    flex: 1,
    gap: 4,
  },
  demandOptionTitle: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  demandOptionMeta: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[600],
  },
  captionInput: {
    minHeight: 96,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    fontFamily,
    fontSize: 13,
    color: colors.secondary,
  },
  videoPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 68,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  videoIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  videoCopy: {
    flex: 1,
    gap: 4,
  },
  videoTitle: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  videoMeta: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[600],
  },
  inlineLoading: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  inlineError: {
    paddingVertical: 16,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  emptyDemands: {
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  mutedText: {
    flex: 1,
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.gray[600],
  },
  errorText: {
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.danger,
  },
  publishButton: {
    marginTop: 4,
  },
  footnote: {
    fontFamily,
    fontSize: 11,
    textAlign: 'center',
    color: colors.gray[500],
  },
  pressed: {
    opacity: 0.8,
  },
})
