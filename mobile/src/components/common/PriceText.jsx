import { StyleSheet, Text } from 'react-native'

import { colors, typography } from '../../theme'
import { formatCurrency } from '../../utils/format'

const { fontFamily, weights } = typography

/**
 * PriceText — naira amount formatted exactly like the website
 * (Intl 'en-NG' NGN). Setting `decimals` > 0 includes the decimal part
 * (the site uses 2 only for form budgets; listings are whole naira).
 */
export default function PriceText({
  amount,
  decimals = 0,
  size = 16,
  weight = weights.bold,
  color = colors.primary,
  align = 'left',
  suffix,
  style,
}) {
  return (
    <Text
      style={[styles.base, { fontSize: size, lineHeight: size * 1.25, fontWeight: weight, color, textAlign: align }, style]}
      accessibilityLabel={suffix ? `${formatCurrency(amount, { decimals })} ${suffix}` : formatCurrency(amount, { decimals })}
    >
      {formatCurrency(amount, { decimals })}
      {suffix ? <Text style={styles.suffix}> {suffix}</Text> : null}
    </Text>
  )
}

const styles = StyleSheet.create({
  base: {
    fontFamily,
  },
  suffix: {
    fontSize: 12,
    fontWeight: weights.medium,
    color: colors.gray[500],
  },
})