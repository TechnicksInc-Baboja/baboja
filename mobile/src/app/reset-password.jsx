import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Keyboard, StyleSheet, Text, View } from 'react-native'

import { AppButton, AuthLayout, DemoNotice, PasswordInput } from '../components'
import { DEMO_NOTICES } from '../services/mock/mockAuth'
import { colors, radii, spacing, typography } from '../theme'
import {
  FIELD_ERRORS,
  isRequired,
  matches,
  MIN_PASSWORD_LENGTH,
} from '../utils/validation'

const { fontFamily, sizes, weights } = typography

export default function ResetPasswordScreen() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [errors, setErrors] = useState({})
  const [notice, setNotice] = useState(
    'UI-only build — passwords are only checked locally, never saved.'
  )

  const clearError = (field) => () => {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = () => {
    Keyboard.dismiss()
    const nextErrors = {}
    if (!isRequired(password)) nextErrors.password = FIELD_ERRORS.passwordRequired
    else if (password.length < MIN_PASSWORD_LENGTH) nextErrors.password = FIELD_ERRORS.passwordShort
    if (!isRequired(password2)) nextErrors.password2 = FIELD_ERRORS.passwordRequired
    else if (!matches(password2, password)) nextErrors.password2 = FIELD_ERRORS.mismatch
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    setNotice(DEMO_NOTICES.reset)
  }

  return (
    <AuthLayout
      icon="refresh-cw"
      title="Reset Password"
      subtitle="Choose a new password for your account."
      footer={
        <Text style={styles.footerText}>
          Back to{' '}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => router.push('/login')}
          >
            Sign In
          </Text>
        </Text>
      }
    >
      <View style={styles.form}>
        <DemoNotice text={notice} />

        <PasswordInput
          label="New password"
          required
          value={password}
          onChangeText={(value) => {
            setPassword(value)
            clearError('password')()
          }}
          helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          textContentType="newPassword"
          error={errors.password}
        />

        <PasswordInput
          label="Confirm new password"
          required
          value={password2}
          onChangeText={(value) => {
            setPassword2(value)
            clearError('password2')()
          }}
          textContentType="newPassword"
          error={errors.password2}
        />

        <AppButton
          title="Reset Password"
          size="lg"
          fullWidth
          onPress={handleSubmit}
          style={styles.submit}
        />
      </View>
    </AuthLayout>
  )
}

const styles = StyleSheet.create({
  form: {
    gap: spacing[2],
  },
  submit: {
    marginTop: 4,
    borderRadius: radii.full,
  },
  footerText: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[600],
    textAlign: 'center',
  },
  link: {
    color: colors.primary,
    fontWeight: weights.semibold,
  },
})