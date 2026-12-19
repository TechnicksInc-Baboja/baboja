import { StyleSheet, Text, View } from 'react-native'

import { colors, typography } from '../../theme'
import { formatLastSeen } from '../../utils/chat'

const { fontFamily, sizes, weights } = typography

/**
 * PresenceLabel — text-only "Online" or "Last seen …". The avatar carries the
 * presence dot so the header does not repeat the same indicator twice.
 */
export default function PresenceLabel({ online = false, lastSeenAt, style, textStyle }) {
  const label = online ? 'Online' : formatLastSeen(lastSeenAt)
  return (
    <View style={[styles.row, style]} accessibilityLabel={label}>
      <Text style={[styles.text, online && styles.online, textStyle]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  text: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[500],
    flexShrink: 1,
  },
  online: {
    color: colors.successDark,
    fontWeight: weights.bold,
  },
})
