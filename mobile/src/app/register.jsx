import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native'

import {
  AppButton,
  AppTextInput,
  AuthLayout,
  AuthSocial,
  FormError,
  FormField,
  PasswordInput,
} from '../components'
import { useSession } from '../context/SessionContext'
import { useGoogleSignIn } from '../hooks/useGoogleSignIn'
import { colors, radii, spacing, typography } from '../theme'
import {
  FIELD_ERRORS,
  isEmail,
  isRequired,
  matches,
  MIN_PASSWORD_LENGTH,
} from '../utils/validation'

const { fontFamily, sizes, weights } = typography

const ROLES = [
  { value: 'buyer', label: 'Buyer', hint: 'I post demands' },
  { value: 'seller', label: 'Seller', hint: 'I fulfill demands' },
]

function splitName(fullName) {
  const parts = String(fullName).trim().split(/\s+/)
  const first = parts.shift() ?? ''
  return { first_name: first, last_name: parts.join(' ') }
}

export default function RegisterScreen() {
  const router = useRouter()
  const { register, googleLogin } = useSession()
  const { signIn: googleSignIn, ready: googleReady } = useGoogleSignIn()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [role, setRole] = useState('buyer')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  // Same reason as `submittingRef`: a fast double tap could open two OAuth
  // browser sessions before `googleBusy` re-renders the button as disabled.
  const googleRef = useRef(false)
  // `submitting` state only updates on the next render, so a rapid double tap
  // could create the account twice. The ref closes that gap synchronously.
  const submittingRef = useRef(false)

  const clearError = (field) => () => {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async () => {
    if (submittingRef.current) return
    Keyboard.dismiss()
    setFormError('')

    const nextErrors = {}
    if (!isRequired(name)) nextErrors.name = FIELD_ERRORS.nameRequired
    if (!isRequired(email)) nextErrors.email = FIELD_ERRORS.emailRequired
    else if (!isEmail(email)) nextErrors.email = FIELD_ERRORS.emailInvalid
    if (!isRequired(password)) nextErrors.password = FIELD_ERRORS.passwordRequired
    else if (password.length < MIN_PASSWORD_LENGTH) nextErrors.password = FIELD_ERRORS.passwordShort
    if (!isRequired(password2)) nextErrors.password2 = FIELD_ERRORS.passwordRequired
    else if (!matches(password2, password)) nextErrors.password2 = FIELD_ERRORS.mismatch
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    submittingRef.current = true
    setSubmitting(true)
    try {
      const { first_name, last_name } = splitName(name)
      await register({
        email: String(email).trim(),
        password,
        password2,
        role,
        first_name,
        last_name,
      })
      // No manual navigation here: SessionContext marks the user as signed in,
      // which flips the Stack.Protected guards in src/app/_layout.jsx and
      // redirects away from this guest-only screen. Navigating from here would
      // race the guard re-render and could target a not-yet-mounted route.
    } catch (error) {
      const fieldErrors = error?.fieldErrors ?? {}
      const nextFieldErrors = {}
      if (fieldErrors.email) nextFieldErrors.email = fieldErrors.email
      if (fieldErrors.password) nextFieldErrors.password = fieldErrors.password
      if (fieldErrors.password2) nextFieldErrors.password2 = fieldErrors.password2
      if (fieldErrors.first_name) nextFieldErrors.name = fieldErrors.first_name
      if (fieldErrors.last_name) nextFieldErrors.name = fieldErrors.last_name
      if (fieldErrors.username) nextFieldErrors.name = fieldErrors.username
      if (fieldErrors.role) nextFieldErrors.role = fieldErrors.role
      if (Object.keys(nextFieldErrors).length) setErrors(nextFieldErrors)
      setFormError(error?.message || 'Account creation failed. Please try again.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // Google sign-up: the selected role is only applied when the backend creates
  // a new account for this Google email; existing accounts keep their roles.
  const handleGoogle = async () => {
    if (googleRef.current || submittingRef.current) return
    Keyboard.dismiss()
    setFormError('')
    googleRef.current = true
    setGoogleBusy(true)
    try {
      const token = await googleSignIn()
      if (!token) return // user closed the Google screen
      await googleLogin(token, role)
    } catch (error) {
      setFormError(error?.message || 'Google sign-up failed. Please try again.')
    } finally {
      googleRef.current = false
      setGoogleBusy(false)
    }
  }

  return (
    <AuthLayout
      icon="user-plus"
      title="Create Account"
      subtitle="Join the marketplace. Create an account to get started."
      footer={
        <Text style={styles.footerText}>
          Already have an account?{' '}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => router.push('/login')}
          >
            Sign in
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
          label="Full name"
          required
          value={name}
          onChangeText={(value) => {
            setName(value)
            clearError('name')()
          }}
          placeholder="John Doe"
          autoCapitalize="words"
          autoCorrect={false}
          error={errors.name}
        />

        <AppTextInput
          label="Email"
          required
          value={email}
          onChangeText={(value) => {
            setEmail(value)
            clearError('email')()
          }}
          placeholder="john@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="emailAddress"
          error={errors.email}
        />

        <PasswordInput
          label="Password"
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
          label="Confirm password"
          required
          value={password2}
          onChangeText={(value) => {
            setPassword2(value)
            clearError('password2')()
          }}
          textContentType="newPassword"
          error={errors.password2}
          returnKeyType="go"
          onSubmitEditing={handleSubmit}
        />

        <FormField label="I am a" required error={errors.role}>
          <View style={styles.roleGroup}>
            {ROLES.map((option) => {
              const active = role === option.value
              return (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    setRole(option.value)
                    clearError('role')()
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${option.label} — ${option.hint}`}
                  style={[styles.roleOption, active && styles.roleOptionActive]}
                >
                  <View style={[styles.radio, active && styles.radioActive]} />
                  <View style={styles.roleTextWrap}>
                    <Text style={[styles.roleLabel, active && styles.roleLabelActive]}>
                      {option.label}
                    </Text>
                    <Text style={styles.roleHint}>{option.hint}</Text>
                  </View>
                  {active ? <View style={styles.roleCheck} /> : null}
                </Pressable>
              )
            })}
          </View>
        </FormField>

        <AppButton
          title="Create Account"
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
  roleGroup: {
    gap: spacing[1],
  },
  roleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  roleOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.gray[400],
  },
  radioActive: {
    borderColor: colors.primary,
  },
  roleTextWrap: {
    flex: 1,
  },
  roleLabel: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  roleLabelActive: {
    color: colors.primary,
  },
  roleHint: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[500],
  },
  roleCheck: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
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
