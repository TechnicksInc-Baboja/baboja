import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native'

import {
  AppButton,
  AppTextInput,
  AuthLayout,
  AuthSocial,
  FormError,
  PasswordInput,
} from '../components'
import { useSession } from '../context/SessionContext'
import { useGoogleSignIn } from '../hooks/useGoogleSignIn'
import { colors, radii, spacing, typography } from '../theme'
import { FIELD_ERRORS, isEmail, isRequired } from '../utils/validation'

const { fontFamily, sizes, weights } = typography

export default function LoginScreen() {
  const router = useRouter()
  const { login, googleLogin } = useSession()
  const { signIn: googleSignIn, ready: googleReady } = useGoogleSignIn()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  // Same reason as `submittingRef`: a fast double tap could open two OAuth
  // browser sessions before `googleBusy` re-renders the button as disabled.
  const googleRef = useRef(false)
  // `submitting` state only updates on the next render, so a rapid double tap
  // could start two sign-in requests. The ref closes that gap synchronously.
  const submittingRef = useRef(false)

  const handleSubmit = async () => {
    if (submittingRef.current) return
    Keyboard.dismiss()
    setFormError('')

    const nextErrors = {}
    if (!isRequired(email)) nextErrors.email = FIELD_ERRORS.emailRequired
    else if (!isEmail(email)) nextErrors.email = FIELD_ERRORS.emailInvalid
    if (!isRequired(password)) nextErrors.password = FIELD_ERRORS.passwordRequired
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    submittingRef.current = true
    setSubmitting(true)
    try {
      await login({ email, password })
      // No manual navigation here: SessionContext marks the user as signed in,
      // which flips the Stack.Protected guards in src/app/_layout.jsx and
      // redirects away from this guest-only screen. Navigating from here would
      // race the guard re-render and could target a not-yet-mounted route.
    } catch (error) {
      const fieldErrors = error?.fieldErrors ?? {}
      const nextFieldErrors = {}
      if (fieldErrors.email) nextFieldErrors.email = fieldErrors.email
      if (fieldErrors.password) nextFieldErrors.password = fieldErrors.password
      if (Object.keys(nextFieldErrors).length) setErrors(nextFieldErrors)
      setFormError(error?.message || 'Sign in failed. Please try again.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // Google sign-in: the OAuth browser/popup runs first, then the Google token
  // is exchanged for a session on our backend. Like `login`, success needs no
  // manual navigation — the Stack.Protected guards redirect on the new session.
  const handleGoogle = async () => {
    if (googleRef.current || submittingRef.current) return
    Keyboard.dismiss()
    setFormError('')
    googleRef.current = true
    setGoogleBusy(true)
    try {
      const token = await googleSignIn()
      if (!token) return // user closed the Google screen
      await googleLogin(token)
    } catch (error) {
      setFormError(error?.message || 'Google sign-in failed. Please try again.')
    } finally {
      googleRef.current = false
      setGoogleBusy(false)
    }
  }

  return (
    <AuthLayout
      icon="lock"
      title="Sign In"
      subtitle="Welcome back. Sign in to continue to your Marketplace account."
      footer={
        <Text style={styles.footerText}>
          Don’t have an account?{' '}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => router.push('/register')}
          >
            Create one
          </Text>
        </Text>
      }
    >
      <View style={styles.form}>
        <AuthSocial
          onGoogle={handleGoogle}
          loading={googleBusy}
          disabled={!googleReady || submitting}
        />

        <FormError message={formError} />

        <AppTextInput
          label="Email"
          required
          value={email}
          onChangeText={(value) => {
            setEmail(value)
            if (errors.email) setErrors((current) => ({ ...current, email: undefined }))
          }}
          placeholder="john@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="emailAddress"
          error={errors.email}
        />

        <View>
          <PasswordInput
            label="Password"
            required
            value={password}
            onChangeText={(value) => {
              setPassword(value)
              if (errors.password)
                setErrors((current) => ({ ...current, password: undefined }))
            }}
            error={errors.password}
            returnKeyType="go"
            onSubmitEditing={handleSubmit}
          />
          <Pressable
            onPress={() => router.push('/forgot-password')}
            hitSlop={8}
            accessibilityRole="link"
            accessibilityLabel="Forgot password"
            style={styles.forgotLink}
          >
            <Text style={styles.forgotText}>Forgot password?</Text>
          </Pressable>
        </View>

        <AppButton
          title="Sign In"
          size="lg"
          fullWidth
          loading={submitting}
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
  forgotLink: {
    alignSelf: 'flex-end',
    marginTop: 2,
  },
  forgotText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.primary,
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
