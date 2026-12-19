import { Image, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'

import { colors, typography } from '../../theme'
import { initials } from '../../utils/format'

const { fontFamily, weights } = typography

/**
 * Avatar — circular user avatar. Shows the user's photo when `uri` is set,
 * otherwise a gradient circle with the name's initials (matching the
 * website's .sb-user-avatar / .df-avatar-* treatment).
 */
export default function Avatar({ name, uri, size = 44, style, children }) {
  const accessible = { accessibilityLabel: name ? `${name} avatar` : 'user avatar' }

  if (uri) {
    return (
      <View style={[styles.frame(size), style]}>
        <Image
          source={{ uri }}
          style={styles.image}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          {...accessible}
        />
      </View>
    )
  }

  return (
    <LinearGradient
      colors={[colors.avatar.start, colors.avatar.end]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.frame(size), style]}
      {...accessible}
    >
      <Text style={[styles.initials(size)]}>{children ?? initials(name)}</Text>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  frame: (size) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.gray[100],
  }),
  image: {
    width: '100%',
    height: '100%',
  },
  initials: (size) => ({
    fontFamily,
    fontSize: Math.max(11, size * 0.34),
    fontWeight: weights.semibold,
    color: colors.white,
    lineHeight: Math.max(13, size * 0.4),
  }),
})