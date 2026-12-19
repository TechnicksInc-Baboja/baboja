import { useEffect, useState } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'

import { colors, radii, typography } from '../../theme'

const { fontFamily, sizes } = typography

/**
 * TypingIndicator — the three-dot bubble plus "<name> is typing…". The label
 * makes the state readable without relying on animation or colour.
 */
export default function TypingIndicator({ name = 'Someone' }) {
  const [dots] = useState(() => [
    new Animated.Value(0.4),
    new Animated.Value(0.4),
    new Animated.Value(0.4),
  ])

  useEffect(() => {
    const loops = dots.map((dot, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 140),
      Animated.timing(dot, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(dot, { toValue: 0.4, duration: 280, useNativeDriver: true }),
      Animated.delay((2 - index) * 140),
    ])))
    loops.forEach((loop) => loop.start())
    return () => loops.forEach((loop) => loop.stop())
  }, [dots])

  return (
    <View style={styles.row} accessibilityLabel={`${name} is typing`}>
      <View style={styles.bubble}>
        {dots.map((dot, index) => (
          <Animated.View key={index} style={[styles.dot, { opacity: dot }]} />
        ))}
      </View>
      <Text style={styles.label} numberOfLines={1}>{name} is typing…</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
    borderBottomLeftRadius: 4,
    backgroundColor: colors.white,
    shadowColor: '#0F172A',
    shadowOpacity: 0.07,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.gray[400],
  },
  label: {
    flexShrink: 1,
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[500],
  },
})
