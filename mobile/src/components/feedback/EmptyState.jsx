import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, typography } from '../../theme'
import AppButton from '../forms/AppButton'

const { fontFamily, sizes, weights } = typography

/**
 * EmptyState — centred empty state (website's .br-empty): a tinted icon
 * circle, title, short description, and an optional call-to-action.
 */
export default function EmptyState({ icon = 'inbox', title, description, actionLabel, onAction, style }) {
  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.iconCircle}>
        <Feather name={icon} size={28} color={colors.primary} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
      {actionLabel && onAction ? (
        <AppButton title={actionLabel} size="sm" onPress={onAction} style={styles.action} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.full,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    fontFamily,
    fontSize: 17,
    fontWeight: weights.bold,
    color: colors.secondary,
    textAlign: 'center',
  },
  description: {
    fontFamily,
    fontSize: 13.5,
    color: colors.gray[600],
    maxWidth: 300,
    lineHeight: 20,
    textAlign: 'center',
  },
  action: {
    marginTop: 6,
  },
})