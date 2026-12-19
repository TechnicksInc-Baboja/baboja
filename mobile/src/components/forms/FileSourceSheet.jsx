import { Feather } from '@expo/vector-icons'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import AppButton from './AppButton'
import { colors, radii, shadows, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography

// Default choices: camera, photo library, file picker. Screens narrow this list
// (an avatar only needs camera + library) or relabel an entry.
export const DEFAULT_SOURCES = [
  { key: 'camera', icon: 'camera', label: 'Take a photo' },
  { key: 'library', icon: 'image', label: 'Choose from library' },
  { key: 'file', icon: 'file-text', label: 'Choose a file' },
]

/**
 * FileSourceSheet — the bottom sheet that asks where a file comes from.
 *
 * Shared by every upload flow (avatar, request photos, offer attachments, chat
 * attachments) so the picker UI and its accessibility behave the same way. The
 * caller owns the picking and uploading; this only reports which source the
 * user tapped.
 */
export default function FileSourceSheet({
  visible,
  title = 'Add a file',
  sources = DEFAULT_SOURCES,
  contained = false,
  onSelect,
  onClose,
}) {
  const insets = useSafeAreaInsets()

  if (!visible) return null

  const sheet = (
    <View style={[styles.overlay, contained && styles.containedOverlay]}>
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[2]) }]}>
        <View style={styles.handle} />
        <Text style={styles.title}>{title}</Text>
        {sources.map((source) => (
          <Pressable
            key={source.key}
            onPress={() => onSelect(source.key)}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
            accessibilityRole="button"
            accessibilityLabel={source.label}
          >
            <Feather name={source.icon} size={18} color={colors.primary} />
            <Text style={styles.optionLabel}>{source.label}</Text>
          </Pressable>
        ))}
        <AppButton title="Cancel" variant="ghost" fullWidth onPress={onClose} />
      </View>
    </View>
  )

  if (contained) return sheet

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {sheet}
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15,23,42,0.35)',
  },
  containedOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: spacing.card,
    paddingTop: spacing[1],
    gap: spacing[1],
    ...shadows.lg,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.gray[300],
    marginBottom: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: typography.sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
    marginBottom: spacing[1],
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2] - 4,
    paddingVertical: 14,
    paddingHorizontal: spacing[1],
    borderRadius: radii.sm,
  },
  optionPressed: {
    backgroundColor: colors.gray[100],
  },
  optionLabel: {
    fontFamily,
    fontSize: typography.sizes.sm,
    fontWeight: weights.medium,
    color: colors.secondary,
  },
})
