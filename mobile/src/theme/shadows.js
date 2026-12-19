import { Platform } from 'react-native'

// Web shadows (--shadow-sm/md/lg/xl) translated to React Native.
// iOS/Web use shadow* props; Android uses elevation only.

function makeShadow(color, opacity, radius, offsetY, elevation) {
  return Platform.select({
    android: { elevation },
    default: {
      shadowColor: color,
      shadowOpacity: opacity,
      shadowRadius: radius,
      shadowOffset: { width: 0, height: offsetY },
    },
  })
}

export const shadows = {
  sm: makeShadow('#000000', 0.06, 3, 1, 1),
  md: makeShadow('#000000', 0.08, 12, 4, 3),
  lg: makeShadow('#000000', 0.1, 24, 8, 6),
  xl: makeShadow('#000000', 0.14, 36, 12, 10),
  primaryGlow: makeShadow('#FF6B35', 0.35, 10, 2, 3),
}

// Fixed dimensions from the website's layout tokens.
export const layout = {
  headerHeight: 60, // --header-h
  sidebarFull: 210, // --sidebar-full (desktop only)
  sidebarMini: 64, // --sidebar-mini (desktop only)
  rightPanel: 280, // .page-right width (desktop only)
  buttonHeight: {
    sm: 32,
    md: 40,
    lg: 48,
  },
}
