import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'
import AppButton from '../forms/AppButton'

const { fontFamily, sizes, weights } = typography

/**
 * ConfirmDialog — native confirmation modal reproducing the website's
 * ConfirmModal: a title, a message, and cancel / confirm buttons. `variant`
 * colours the confirm action (primary | danger). Uses RN `Modal` so it works
 * on Android, iOS and web without browser `alert()`.
 */
export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  onConfirm,
  onCancel,
  loading = false,
  error,
}) {
  if (!visible) return null
  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={loading ? undefined : onCancel} accessibilityRole="button" accessibilityLabel="Dismiss dialog">
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} accessibilityLabel={title}>
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
          <View style={styles.row}>
            <AppButton
              title={cancelLabel}
              variant="ghost"
              onPress={onCancel}
              disabled={loading}
              style={styles.flex}
            />
            <AppButton
              title={confirmLabel}
              variant={variant}
              onPress={onConfirm}
              loading={loading}
              style={styles.flex}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.page,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: spacing[3],
    gap: spacing[2],
  },
  title: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  message: {
    fontFamily,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.gray[600],
  },
  error: {
    fontFamily,
    fontSize: 13,
    color: colors.danger,
  },
  row: {
    flexDirection: 'row',
    gap: spacing[2],
    marginTop: spacing[1],
  },
  flex: {
    flex: 1,
  },
})