import { Feather } from '@expo/vector-icons'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * Sheet — bottom-sheet shell used by the wallet forms (deposit / withdraw).
 *
 * Owns the overlay, the rounded panel, the close affordance, safe-area bottom
 * padding and keyboard avoidance, so the forms inside only deal with fields.
 * Follows the same pattern as `FilterSheet`.
 */
export default function Sheet({
  visible,
  title,
  subtitle,
  onClose,
  children,
  footer,
  closeDisabled = false,
}) {
  const insets = useSafeAreaInsets()

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable
          style={styles.backdrop}
          onPress={closeDisabled ? undefined : onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.kav}
        >
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={styles.title}>{title}</Text>
                {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
              </View>
              <Pressable
                onPress={closeDisabled ? undefined : onClose}
                disabled={closeDisabled}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
              >
                <Feather
                  name="x"
                  size={20}
                  color={closeDisabled ? colors.gray[300] : colors.gray[500]}
                />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>

            {footer ? <View style={styles.footer}>{footer}</View> : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  kav: {
    width: '100%',
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing[1],
    paddingHorizontal: spacing[3],
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.gray[300],
    marginBottom: spacing[1],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1],
    marginBottom: spacing[2],
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily,
    fontSize: sizes.lg - 2,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[500],
  },
  body: {
    gap: spacing[2],
    paddingBottom: spacing[1],
  },
  footer: {
    paddingTop: spacing[2],
  },
})
