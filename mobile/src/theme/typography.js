import { Platform } from 'react-native'

// The website lists 'Inter', 'Segoe UI', system-ui, sans-serif but does not
// load a webfont, so it effectively renders the platform's system font.
// We use the native system font to match that result without adding a font.

const fontFamily = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'System',
})

const standardWeights = {
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
}

// Android's system font resolver only distinguishes regular and bold weights.
const weights = Platform.OS === 'android'
  ? { ...standardWeights, medium: '400', semibold: '700', extrabold: '700' }
  : standardWeights

export const typography = {
  fontFamily,

  sizes: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 20,
    xl: 24,
  },

  lineHeights: {
    sm: 1.35,
    md: 1.5,
    lg: 1.65,
  },

  weights,
}
