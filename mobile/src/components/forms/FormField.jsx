import { StyleSheet, Text, View } from 'react-native'

import { colors, typography } from '../../theme'

const { fontFamily, weights } = typography

/**
 * FormField — generic labelled field wrapper for any control (a segmented
 * picker, a chip group, etc.), mirroring the website's `${label} + error`
 * pattern. For plain text entry prefer `AppTextInput`, which renders its own
 * label and error.
 */
export default function FormField({ label, required = false, error, helper, children }) {
  return (
    <View style={styles.wrap}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.required}> *</Text> : null}
        </Text>
      ) : null}
      {children}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!error && helper ? <Text style={styles.helper}>{helper}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  required: {
    color: colors.danger,
  },
  error: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  helper: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
  },
})