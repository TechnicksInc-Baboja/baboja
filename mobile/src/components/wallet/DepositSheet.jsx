import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import AppButton from '../forms/AppButton'
import AppTextInput from '../forms/AppTextInput'
import FormError from '../forms/FormError'
import { colors, radii, spacing, typography } from '../../theme'
import { isPositiveDecimal } from '../../utils/validation'
import { formatCurrency } from '../../utils/format'
import Sheet from './Sheet'

const { fontFamily, sizes, weights } = typography

const QUICK_AMOUNTS = ['1000', '2000', '5000', '10000']

/**
 * DepositSheet — "Add money" form for the wallet.
 *
 * Starts a Paystack deposit through `onSubmit(amount)` (owned by the wallet
 * screen). The parent opens the checkout and confirms the payment; this
 * component only collects and validates the amount and reports the result.
 * `onSubmit` may throw an ApiError, whose `fieldErrors.amount` is shown under
 * the input and whose `message` is shown as the form error.
 */
export default function DepositSheet({ visible, onClose, onSubmit }) {
  const [amount, setAmount] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // `{ confirmed, failed, message }`. `confirmed` is true only when the API
  // verified the payment and credited the wallet; `failed` means Paystack
  // reported that the payment did not complete. On web the checkout can only be
  // opened, so the sheet must not claim a confirmation.
  const [result, setResult] = useState(null)

  // Each opening starts from a clean form; a previous deposit's result or
  // error message must not leak into the next one. Resetting on close (rather
  // than in an effect) also keeps the sheet's slide-in animation.
  const resetForm = () => {
    setAmount('')
    setFieldError('')
    setFormError('')
    setResult(null)
    setSubmitting(false)
  }

  const handleSubmit = async () => {
    const value = String(amount ?? '').trim()
    setFieldError('')
    setFormError('')

    if (!value) return setFieldError('Enter an amount to add.')
    if (!isPositiveDecimal(value)) {
      return setFieldError('Enter an amount with up to 2 decimals (e.g. 1000 or 1000.50).')
    }
    if (Number(value) < 1) return setFieldError('Amount must be at least ₦1.00.')

    setSubmitting(true)
    try {
      const started = await onSubmit(value)
      setResult({
        confirmed: Boolean(started?.confirmed),
        failed: Boolean(started?.failed),
        message: started?.message || 'Follow the payment steps to finish.',
      })
    } catch (error) {
      setFieldError(error?.fieldErrors?.amount || '')
      setFormError(
        error?.fieldErrors?.amount ||
          error?.fieldErrors?.reference ||
          error?.message ||
          'Could not start the deposit. Please try again.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const close = () => {
    if (submitting) return
    resetForm()
    onClose()
  }

  if (result) {
    const resultTitle = result.confirmed
      ? 'Deposit confirmed'
      : result.failed
        ? 'Payment not completed'
        : 'Deposit not confirmed yet'
    return (
      <Sheet visible={visible} title="Deposit" onClose={close}>
        <View
          style={result.confirmed ? styles.successBox : styles.infoBox}
          accessibilityRole="alert"
        >
          <Text style={result.confirmed ? styles.successTitle : styles.infoTitle}>
            {resultTitle}
          </Text>
          <Text style={styles.successText}>{result.message}</Text>
        </View>
        <AppButton title="Done" fullWidth onPress={close} />
      </Sheet>
    )
  }

  return (
    <Sheet
      visible={visible}
      title="Add money"
      subtitle="Fund your wallet with Paystack. You can spend it on escrow payments and withdrawals."
      onClose={close}
      closeDisabled={submitting}
      footer={
        <AppButton
          title={submitting ? 'Waiting for payment…' : 'Continue to payment'}
          fullWidth
          loading={submitting}
          onPress={handleSubmit}
        />
      }
    >
      <AppTextInput
        label="Amount"
        required
        value={amount}
        onChangeText={setAmount}
        placeholder="0.00"
        prefix="₦"
        keyboardType="decimal-pad"
        error={fieldError}
        helper="Charged in Naira. The wallet is credited once Paystack confirms the payment."
        disabled={submitting}
      />

      <View style={styles.chips}>
        {QUICK_AMOUNTS.map((value) => (
          <Text
            key={value}
            onPress={submitting ? undefined : () => setAmount(value)}
            style={[styles.chip, amount === value && styles.chipActive]}
            accessibilityRole="button"
            accessibilityLabel={`Use ${formatCurrency(value)}`}
          >
            ₦{Number(value).toLocaleString('en-NG')}
          </Text>
        ))}
      </View>

      <Text style={styles.note}>
        Payment opens in a secure browser. You are returned to the app after paying and the
        deposit is confirmed automatically; if that does not happen, tap “Check payment
        status” on the wallet screen.
      </Text>

      <FormError message={formError} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  chip: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.secondary,
    backgroundColor: colors.gray[100],
    borderRadius: radii.pill,
    paddingVertical: 7,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  chipActive: {
    color: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  note: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[500],
  },
  successBox: {
    gap: 4,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: 'rgba(22,163,74,0.25)',
    borderRadius: radii.sm,
    padding: spacing[2],
  },
  successTitle: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.successDark,
  },
  infoBox: {
    gap: 4,
    backgroundColor: colors.infoBg,
    borderWidth: 1,
    borderColor: 'rgba(37,99,235,0.25)',
    borderRadius: radii.sm,
    padding: spacing[2],
  },
  infoTitle: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.info,
  },
  successText: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
  },
})
