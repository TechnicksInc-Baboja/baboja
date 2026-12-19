import { Feather } from '@expo/vector-icons'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Card from '../../components/common/Card'
import StatusBadge from '../../components/common/StatusBadge'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import AppButton from '../../components/forms/AppButton'
import FormError from '../../components/forms/FormError'
import ScreenContainer from '../../components/layout/ScreenContainer'
import {
  EVIDENCE_MIME_TYPES,
  MAX_EVIDENCE_BYTES,
  MAX_EVIDENCE_FILES,
} from '../../constants/disputes'
import { useSession } from '../../context/SessionContext'
import {
  deleteDisputeEvidence,
  fetchDisputeById,
  uploadDisputeEvidence,
} from '../../services/api/handlers'
import { absoluteMediaUrl, attachmentNameFrom } from '../../services/api/uploads'
import { colors, radii, spacing, typography } from '../../theme'
import { formatFullDateTime } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

const RESOLVED_STATUSES = ['resolved', 'rejected']

export default function DisputeDetailScreen() {
  const { id } = useLocalSearchParams()
  const { user } = useSession()
  const insets = useSafeAreaInsets()

  const [d, setD] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [busy, setBusy] = useState(null) // 'upload' | 'delete'
  const [actionError, setActionError] = useState(null)

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (!quiet) setLoading(true)
      setError(null)
      try {
        setD(await fetchDisputeById(id))
      } catch (e) {
        if (quiet) setActionError(e.message || 'Could not refresh this dispute.')
        else setError(e.message || 'Failed to load dispute')
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [id]
  )

  useEffect(() => {
    load()
  }, [load])

  const evidence = d?.evidence || []
  const isResolved = RESOLVED_STATUSES.includes(d?.status)
  const mine = evidence.filter((item) => item.submitted_by === user?.email)
  const canAddEvidence = !isResolved && mine.length < MAX_EVIDENCE_FILES

  const attach = async (source) => {
    setSheetOpen(false)
    setActionError(null)

    let file = null
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) {
          setActionError('Camera access is needed to take a photo.')
          return
        }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.8,
        })
        if (result.canceled) return
        file = result.assets?.[0]
      } else if (source === 'library') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
        if (!permission.granted) {
          setActionError('Photo library access is needed to attach a photo.')
          return
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.8,
        })
        if (result.canceled) return
        file = result.assets?.[0]
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          type: EVIDENCE_MIME_TYPES,
          copyToCacheDirectory: true,
          multiple: false,
        })
        if (result.canceled) return
        file = result.assets?.[0]
      }
    } catch {
      setActionError('The file picker could not be opened.')
      return
    }

    if (!file) return

    const size = file.fileSize ?? file.size
    if (size && size > MAX_EVIDENCE_BYTES) {
      setActionError('Each evidence file must be 2 MB or smaller.')
      return
    }

    setBusy('upload')
    try {
      await uploadDisputeEvidence(d.id, file)
      await load({ quiet: true })
    } catch (e) {
      setActionError(e.message || 'Could not upload the evidence file.')
    } finally {
      setBusy(null)
    }
  }

  const removeEvidence = async (evidenceItem) => {
    setDeleteTarget(null)
    setActionError(null)
    setBusy('delete')
    try {
      await deleteDisputeEvidence(evidenceItem.id)
      await load({ quiet: true })
    } catch (e) {
      setActionError(e.message || 'Could not delete the evidence file.')
    } finally {
      setBusy(null)
    }
  }

  const openEvidence = async (file) => {
    const url = absoluteMediaUrl(file)
    if (!url) return
    try {
      await Linking.openURL(url)
    } catch {
      setActionError('This file could not be opened on this device.')
    }
  }

  if (loading) return <LoadingView label="Loading dispute…" />
  if (error) return <ErrorView message={String(error)} onRetry={() => load()} />
  if (!d) return <EmptyState title="Dispute not found" />

  const status = colors.disputeStatus[d.status]

  return (
    <ScreenContainer scroll edges={['left', 'right']}>
      {actionError ? <FormError message={actionError} /> : null}

      <Card style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.title}>Dispute #{d.id}</Text>
          {status ? (
            <StatusBadge label={status.label} bg={status.bg} color={status.color} size="sm" />
          ) : null}
        </View>
        <Row label="Demand" value={d.buyer_request_title || 'Buyer demand'} />
        <Row label="Reason" value={d.reason} />
        <Row label="Raised by" value={String(d.raised_by)} />
        <Row label="Created" value={formatFullDateTime(d.created_at)} />
        {d.resolved_at ? <Row label="Resolved" value={formatFullDateTime(d.resolved_at)} /> : null}
        {d.reviewed_by ? <Row label="Reviewer" value={String(d.reviewed_by)} /> : null}
        {d.resolution_type ? <Row label="Resolution" value={resolutionLabel(d)} /> : null}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.section}>Description</Text>
        <Text style={styles.body}>{d.description || '—'}</Text>
      </Card>

      {d.admin_notes ? (
        <Card style={styles.card}>
          <Text style={styles.section}>Admin notes</Text>
          <Text style={styles.body}>{d.admin_notes}</Text>
        </Card>
      ) : null}

      <Card style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.section}>Evidence</Text>
          {mine.length > 0 ? (
            <Text style={styles.counter}>
              {mine.length} of {MAX_EVIDENCE_FILES} files
            </Text>
          ) : null}
        </View>

        {evidence.length === 0 ? (
          <Text style={styles.body}>No evidence submitted yet.</Text>
        ) : (
          <View style={styles.evidenceList}>
            {evidence.map((item) => {
              const own = item.submitted_by === user?.email
              return (
                <View key={String(item.id)} style={styles.evidenceRow}>
                  <Pressable
                    style={styles.evidenceMain}
                    onPress={() => openEvidence(item.file)}
                    accessibilityRole="link"
                    accessibilityLabel={`Open ${fileName(item.file, item.filename)}`}
                  >
                    <Feather name="file-text" size={16} color={colors.info} />
                    <View style={styles.evidenceInfo}>
                      <Text style={styles.evidenceName} numberOfLines={1}>
                        {fileName(item.file, item.filename)}
                      </Text>
                      <Text style={styles.evidenceMeta} numberOfLines={1}>
                        {item.submitted_by || 'Unknown'} · {formatFullDateTime(item.created_at)}
                      </Text>
                      {item.description ? (
                        <Text style={styles.evidenceNote}>{item.description}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                  {own && !isResolved ? (
                    <Pressable
                      onPress={() => setDeleteTarget(item)}
                      disabled={busy !== null}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${fileName(item.file, item.filename)}`}
                      style={styles.deleteBtn}
                    >
                      <Feather name="trash-2" size={15} color={colors.danger} />
                    </Pressable>
                  ) : null}
                </View>
              )
            })}
          </View>
        )}

        {isResolved ? (
          <Text style={styles.helper}>Evidence is locked once a dispute is resolved.</Text>
        ) : canAddEvidence ? (
          <AppButton
            title={busy === 'upload' ? 'Uploading…' : 'Add evidence'}
            icon="upload"
            variant="outline"
            size="sm"
            loading={busy === 'upload'}
            disabled={busy !== null}
            onPress={() => {
              setActionError(null)
              setSheetOpen(true)
            }}
          />
        ) : (
          <Text style={styles.helper}>
            You have reached the {MAX_EVIDENCE_FILES}-file limit for this dispute.
          </Text>
        )}
      </Card>

      <Text style={styles.footnote}>
        The platform holds the escrow while the dispute is reviewed. Resolution is
        decided by an admin, so nothing is paid out from this screen.
      </Text>

      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetOpen(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            style={styles.backdrop}
            onPress={() => setSheetOpen(false)}
            accessibilityLabel="Close"
          />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[2]) }]}>
            <View style={styles.handle} />
            <Text style={styles.sheetTitle}>Add evidence</Text>
            <SourceOption
              icon="camera"
              label="Take a photo"
              onPress={() => attach('camera')}
            />
            <SourceOption
              icon="image"
              label="Choose from library"
              onPress={() => attach('library')}
            />
            <SourceOption
              icon="file-text"
              label="Choose a file (PDF, DOC, TXT)"
              onPress={() => attach('document')}
            />
            <AppButton
              title="Cancel"
              variant="ghost"
              fullWidth
              onPress={() => setSheetOpen(false)}
            />
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(deleteTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteTarget(null)}
      >
        <View style={styles.overlayCenter}>
          <Pressable
            style={styles.backdrop}
            onPress={() => setDeleteTarget(null)}
            accessibilityLabel="Close"
          />
          <View style={styles.confirmCard}>
            <Text style={styles.sheetTitle}>Delete this file?</Text>
            <Text style={styles.body}>
              {deleteTarget ? fileName(deleteTarget.file, deleteTarget.filename) : ''} will be removed from
              the dispute.
            </Text>
            <View style={styles.confirmActions}>
              <AppButton
                title="Keep file"
                variant="outline"
                onPress={() => setDeleteTarget(null)}
                style={styles.confirmBtn}
              />
              <AppButton
                title="Delete"
                variant="danger"
                loading={busy === 'delete'}
                onPress={() => removeEvidence(deleteTarget)}
                style={styles.confirmBtn}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  )
}

function Row({ label, value }) {
  return (
    <View style={styles.row2}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  )
}

function SourceOption({ icon, label, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.sourceOption, pressed && styles.pressed]}
    >
      <Feather name={icon} size={18} color={colors.secondary} />
      <Text style={styles.sourceLabel}>{label}</Text>
      <Feather name="chevron-right" size={16} color={colors.gray[400]} />
    </Pressable>
  )
}

function resolutionLabel(dispute) {
  if (dispute.resolution_type === 'full_release') return 'Full release to seller'
  if (dispute.resolution_type === 'full_refund') return 'Full refund to buyer'
  if (dispute.resolution_type === 'split') {
    return `Split (buyer ${dispute.settled_amount_buyer}, seller ${dispute.settled_amount_seller})`
  }
  return dispute.resolution_type
}

/** Display name for an evidence file, preferring the server's filename. */
function fileName(file, name) {
  return name || attachmentNameFrom(file, 'Evidence file')
}

const styles = StyleSheet.create({
  card: { marginBottom: 12, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row2: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing[1] },
  title: { fontSize: 16, fontWeight: '700', color: colors.gray[900] },
  section: { fontWeight: '700', color: colors.gray[900] },
  body: { color: colors.gray[800], fontSize: sizes.sm - 1, lineHeight: 19 },
  label: { color: colors.gray[600], fontSize: 13 },
  value: { fontWeight: '600', color: colors.gray[900], fontSize: 13, flexShrink: 1, textAlign: 'right' },
  counter: { fontSize: 12, color: colors.gray[500] },
  evidenceList: { gap: 8 },
  evidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  evidenceMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  evidenceInfo: { flex: 1, gap: 2 },
  evidenceName: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  evidenceMeta: { fontFamily, fontSize: 11.5, color: colors.gray[500] },
  evidenceNote: { fontFamily, fontSize: 12, color: colors.gray[700] },
  deleteBtn: { padding: 4 },
  helper: { fontSize: 12, color: colors.gray[500], lineHeight: 17 },
  footnote: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.gray[500],
    paddingBottom: spacing[2],
  },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  overlayCenter: { flex: 1, justifyContent: 'center', padding: spacing[3] },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(30, 41, 59, 0.45)',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing[1],
    paddingHorizontal: spacing[2],
    gap: 8,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.gray[200],
    alignSelf: 'center',
    marginVertical: 4,
  },
  sheetTitle: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
    marginBottom: 4,
  },
  sourceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
  },
  sourceLabel: { flex: 1, fontFamily, fontSize: sizes.sm, color: colors.gray[800] },
  pressed: { opacity: 0.85 },
  confirmCard: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: spacing[2],
  },
  confirmActions: { flexDirection: 'row', gap: 8 },
  confirmBtn: { flex: 1 },
})
