import { Feather } from '@expo/vector-icons'
import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

export default function CallPanel() {
  return (
    <View style={styles.card}>
      <View style={styles.copy}>
        <Text style={styles.title}>Mobile voice & video calls</Text>
        <Text style={styles.description}>
          Calling requires the native mobile development build. Continue this conversation in the BabOja mobile app.
        </Text>
      </View>
      <Pressable
        onPress={() => router.push('/calls/history')}
        accessibilityRole="button"
        style={styles.history}
      >
        <Feather name="clock" size={16} color={colors.secondary} />
        <Text style={styles.historyText}>Call history</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: spacing[2],
    marginHorizontal: spacing[2],
    marginTop: spacing[2],
    padding: spacing[2],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  copy: { gap: 3 },
  title: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  description: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  history: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  historyText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
})
