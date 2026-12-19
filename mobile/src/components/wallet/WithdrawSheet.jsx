import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import AppButton from '../forms/AppButton'
import AppTextInput from '../forms/AppTextInput'
import FormError from '../forms/FormError'
import Sheet from './Sheet'
import { NIGERIAN_BANKS } from '../../constants/banks'
import { colors, radii, spacing, typography } from '../../theme'
import { formatCurrency } from '../../utils/format'
import { isPositiveDecimal } from '../../utils/validation'

const { fontFamily, sizes, weights } = typography

const ACCOUNT_NUMBER_REGEX = /^\d{10}$/

/**
 * WithdrawSheet — pays out of the wallet to a Nigerian bank account.
 *
 * `onSubmit({ amount, bankCode, accountNumber, accountName })` is owned by the
 * wallet screen. The API rejects overdraws, locked wallets and Paystack
 * failures; those messages surface here through `FormError` / field errors.
 *
 * The bank list replaces the form inside the same sheet (no nested modals,
 * which are unreliable on Android).
 */
export default function WithdrawSheet({ visible, onClose, balance = '0.00', onSubmit }) {
  const [mode, setMode] = useState('form')
  const [amount, setAmount] = useState('')
  const [bank, setBank] = useState(null)
  const [accountNumber, setAccountNumber] = useState('')
  const [accountName, setAccountName] = useState('')
  const [search, setSearch] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState('')

  // Reset the form on close (not in an effect) so every opening starts clean
  // and the sheet keeps its slide-in animation.
  const resetForm = () => {
    setMode('form')
    setAmount('')
    setBank(null)
    setAccountNumber('')
    setAccountName('')
    setSearch('')
    setErrors({})
    setFormError('')
    setSubmitting(false)
    setSuccess('')
  }

  const handleSubmit = async () => {
    const value = String(amount ?? '').trim()
    const nextErrors = {}

    if (!value) nextErrors.amount = 'Enter an amount to withdraw.'
    else if (!isPositiveDecimal(value)) {
      nextErrors.amount = 'Enter an amount with up to 2 decimals (e.g. 500 or 500.50).'
    } else if (Number(value) < 0.01) {
      nextErrors.amount = 'Amount must be at least 0.01.'
    } else if (Number(value) > Number(balance)) {
      nextErrors.amount = 'Amount is more than your available balance.'
    }

    if (!bank) nextErrors.bank = 'Choose the bank that receives the money.'
    if (!ACCOUNT_NUMBER_REGEX.test(String(accountNumber).trim())) {
      nextErrors.accountNumber = 'Enter the 10-digit account number.'
    }
    if (!String(accountName).trim()) nextErrors.accountName = 'Enter the account name.'

    setErrors(nextErrors)
    setFormError('')
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    try {
      const result = await onSubmit({
        amount: value,
        bankCode: bank.code,
        accountNumber: String(accountNumber).trim(),
        accountName: String(accountName).trim(),
      })
      const status = ['pending', 'awaiting_otp', 'completed', 'failed', 'unknown'].includes(result?.status)
        ? result.status
        : 'unknown'
      setSuccess({
        status,
        message: result?.message || 'Withdrawal status unavailable.',
      })
    } catch (error) {
      setErrors({
        amount: error?.fieldErrors?.amount || '',
        bank: error?.fieldErrors?.bank_code || '',
        accountNumber: error?.fieldErrors?.account_number || '',
        accountName: error?.fieldErrors?.account_name || '',
      })
      setFormError(
        error?.fieldErrors?.transfer ||
          error?.fieldErrors?.status ||
          error?.fieldErrors?.idempotency_key ||
          error?.fieldErrors?.amount ||
          error?.message ||
          'The withdrawal failed. Please try again.'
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

  const filteredBanks = NIGERIAN_BANKS.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  if (success) {
    return (
      <Sheet visible={visible} title="Withdrawal" onClose={close}>
        <View
          style={[
            styles.successBox,
            success.status === 'failed' && styles.failureBox,
            (success.status === 'unknown' || success.status === 'awaiting_otp') && styles.infoBox,
          ]}
          accessibilityRole="alert"
        >
          <Text
            style={[
              styles.successTitle,
              success.status === 'failed' && styles.failureTitle,
              (success.status === 'unknown' || success.status === 'awaiting_otp') && styles.infoTitle,
            ]}
          >
            {success.status === 'failed'
              ? 'Withdrawal failed'
              : success.status === 'unknown'
                ? 'Withdrawal status unknown'
                : success.status === 'awaiting_otp'
                  ? 'OTP authorization required'
                : success.status === 'pending'
                  ? 'Withdrawal processing'
                  : 'Withdrawal sent'}
          </Text>
          <Text style={styles.successText}>{success.message}</Text>
        </View>
        <AppButton title="Done" fullWidth onPress={close} />
      </Sheet>
    )
  }

  if (mode === 'banks') {
    return (
      <Sheet
        visible={visible}
        title="Choose bank"
        subtitle="The bank account that receives the money."
        onClose={() => setMode('form')}
      >
        <AppTextInput
          label="Search banks"
          value={search}
          onChangeText={setSearch}
          placeholder="e.g. GTBank"
          autoCapitalize="words"
          autoCorrect={false}
        />
        <View style={styles.bankList}>
          {filteredBanks.map((item) => (
            <Pressable
              key={item.name}
              onPress={() => {
                setBank(item)
                setErrors((prev) => ({ ...prev, bank: '' }))
                setMode('form')
              }}
              accessibilityRole="button"
              accessibilityLabel={item.name}
              style={({ pressed }) => [styles.bankRow, pressed && styles.bankRowPressed]}
            >
              <Text style={styles.bankName}>{item.name}</Text>
              <Text style={styles.bankCode}>{item.code}</Text>
            </Pressable>
          ))}
          {filteredBanks.length === 0 ? (
            <Text style={styles.note}>No bank matches “{search.trim()}”.</Text>
          ) : null}
        </View>
      </Sheet>
    )
  }

  return (
    <Sheet
      visible={visible}
      title="Withdraw"
      subtitle={`Available balance: ${formatCurrency(balance)}`}
      onClose={close}
      closeDisabled={submitting}
      footer={
        <AppButton
          title={submitting ? 'Sending…' : 'Withdraw'}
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
        error={errors.amount}
        disabled={submitting}
      />

      <View style={styles.field}>
        <Text style={styles.label}>
          Bank<Text style={styles.required}> *</Text>
        </Text>
        <Pressable
          onPress={submitting ? undefined : () => setMode('banks')}
          accessibilityRole="button"
          accessibilityLabel={bank ? `Bank: ${bank.name}` : 'Choose bank'}
          style={({ pressed }) => [
            styles.select,
            errors.bank && styles.selectError,
            pressed && styles.selectPressed,
          ]}
        >
          <Text style={bank ? styles.selectValue : styles.selectPlaceholder}>
            {bank ? bank.name : 'Select your bank'}
          </Text>
          <Text style={styles.selectChevron}>›</Text>
        </Pressable>
        {errors.bank ? <Text style={styles.error}>{errors.bank}</Text> : null}
      </View>

      <AppTextInput
        label="Account number"
        required
        value={accountNumber}
        onChangeText={setAccountNumber}
        placeholder="0123456789"
        keyboardType="number-pad"
        maxLength={10}
        error={errors.accountNumber}
        disabled={submitting}
      />

      <AppTextInput
        label="Account name"
        required
        value={accountName}
        onChangeText={setAccountName}
        placeholder="Name on the bank account"
        autoCapitalize="words"
        autoCorrect={false}
        error={errors.accountName}
        disabled={submitting}
      />

      <Text style={styles.note}>
        Paystack sends the money to this account. Withdrawals leave the balance immediately and
        cannot be cancelled from the app.
      </Text>

      <FormError message={formError} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  field: {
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
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectError: {
    borderColor: colors.danger,
  },
  selectPressed: {
    backgroundColor: colors.gray[50],
  },
  selectValue: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.secondary,
  },
  selectPlaceholder: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[400],
  },
  selectChevron: {
    fontFamily,
    fontSize: 20,
    color: colors.gray[500],
  },
  error: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  note: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[500],
  },
  bankList: {
    gap: 2,
  },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.gray[100],
  },
  bankRowPressed: {
    backgroundColor: colors.gray[50],
  },
  bankName: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.secondary,
  },
  bankCode: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[400],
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
  failureBox: {
    backgroundColor: colors.dangerBg,
    borderColor: 'rgba(220,38,38,0.25)',
  },
  failureTitle: {
    color: colors.dangerDark,
  },
  infoBox: {
    backgroundColor: colors.infoBg,
    borderColor: 'rgba(37,99,235,0.25)',
  },
  infoTitle: {
    color: colors.info,
  },
  successText: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
  },
})
