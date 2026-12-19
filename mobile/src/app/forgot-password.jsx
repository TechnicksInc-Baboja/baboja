import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Keyboard, StyleSheet, Text, View } from 'react-native'

import {
  AppButton,
  AppTextInput,
  AuthLayout,
  DemoNotice,
} from '../components'
import { DEMO_NOTICES } from '../services/mock/mockAuth'
import { colors, radii, spacing, typography } from '../theme'
import { FIELD_ERRORS, isEmail, isRequired } from '../utils/validation'

const { fontFamily, sizes, weights } = typography

export default function ForgotPasswordScreen() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [error, setError] = useState(undefined)
  const [notice, setNotice] = useState(
    'UI-only build — no reset emails are sent.'
  )

  const handleSubmit = () => {
    Keyboard.dismiss()
    if (!isRequired(email)) {
      setError(FIELD_ERRORS.emailRequired)
      return
    }
    if (!isEmail(email)) {
      setError(FIELD_ERRORS.emailInvalid)
      return
    }
    setError(undefined)
    setNotice(DEMO_NOTICES.forgot(email.trim()))
  }

  return (
    <AuthLayout
      icon="key"
      title="Forgot Password"
      subtitle={
        'Enter your account email and we’ll send you a link to reset your password.'
      }
      footer={
        <Text style={styles.footerText}>
          Remembered it?{' '}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => router.push('/login')}
          >
            Back to Sign In
          </Text>
        </Text>
      }
    >
      <View style={styles.form}>
        <DemoNotice text={notice} />

        <AppTextInput
          label="Email"
          required
          value={email}
          onChangeText={(value) => {
            setEmail(value)
            if (error) setError(undefined)
          }}
          placeholder="john@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="emailAddress"
          error={error}
        />

        <AppButton
          title="Send Reset Link"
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