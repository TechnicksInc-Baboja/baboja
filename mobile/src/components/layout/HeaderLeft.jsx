import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, View } from 'react-native'
import { router, useCanGoBack } from 'expo-router'

import { useDrawer } from '../../context/DrawerContext'
import { colors } from '../../theme'

/**
 * HeaderLeft — the app header's left cluster: a navigation rail toggle,
 * followed by a back arrow when the current screen can go back.
 * Auth screens pass `showMenu={false}` to keep just the back arrow.
 */
export default function HeaderLeft({ showMenu = true }) {
  const { toggleRail, toggleRailExpanded, isRailVisible, isRailExpanded } = useDrawer()
  // `router.canGoBack()` walks the focus listeners and calls
  // navigation.isFocused(); reading it during render warns (and can be stale).
  // The hook reads the same value from context during render.
  const canGoBack = useCanGoBack()
  const toggleNavigation = () => {
    if (isRailVisible && isRailExpanded) {
      toggleRailExpanded()
      return
    }
    toggleRail()
  }
  return (
    <View style={styles.row}>
      {showMenu ? (
        <Pressable
          onPress={toggleNavigation}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={
            isRailVisible && isRailExpanded
              ? 'Collapse navigation rail'
              : isRailVisible ? 'Hide navigation rail' : 'Show navigation rail'
          }
          style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        >
          <Feather
            name={isRailVisible && !isRailExpanded ? 'x' : 'menu'}
            size={22}
            color={colors.secondary}
          />
        </Pressable>
      ) : null}
      {canGoBack ? (
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        >
          <Feather name="arrow-left" size={22} color={colors.secondary} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  btn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pressed: {
    opacity: 0.6,
  },
})
