import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet } from 'react-native'

import { useDrawer } from '../../context/DrawerContext'
import { colors } from '../../theme'

/**
 * MenuButton — the header hamburger that toggles the compact side rail.
 * Rendered via `headerLeft` on the tab screens.
 */
export default function MenuButton() {
  const { toggleRail, toggleRailExpanded, isRailVisible, isRailExpanded } = useDrawer()

  const toggleNavigation = () => {
    if (isRailVisible && isRailExpanded) {
      toggleRailExpanded()
      return
    }
    toggleRail()
  }

  return (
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
  )
}

const styles = StyleSheet.create({
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  pressed: {
    opacity: 0.6,
  },
})
