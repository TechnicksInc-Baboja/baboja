import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { API_ENABLED } from '../../services/api/baseConfig'
import { colors, radii, typography } from '../../theme'

const { fontFamily, weights } = typography

/**
 * DemoNotice — the inline information banner used across the app.
 *
 * The "Demo" tag only belongs on a UI-only build. Once the app is wired to the
 * live API (API_ENABLED) the banner is just an informational notice and must
 * not imply the screen is simulated.
 */
export default function DemoNotice({ text, style }) {
  return (
    <View style={[styles.wrap, style]} accessibilityRole="alert">
      <Feather name="info" size={15} color={colors.info} />
      <Text style={styles.text}>
        {API_ENABLED ? null : <Text style={styles.tag}>Demo · </Text>}
        {text}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.infoBg,
    borderWidth: 1,
    borderColor: 'rgba(37,99,235,0.25)',
    borderRadius: radii.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  text: {
    flex: 1,
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[600],
  },
  tag: {
    fontWeight: weights.semibold,
    color: colors.info,
  },
})
