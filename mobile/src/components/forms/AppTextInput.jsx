import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'

import { colors, radii, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * AppTextInput — labelled text field reproducing the website's form fields
 * (.review-form-field + .brc-input). Shows `label` (with an asterisk when
 * `required`), the input box, and an `error` / `helper` line below.
 *
 * `prefix` renders (e.g. the naira sign) inside the field's left side.
 */
export default function AppTextInput({
  label,
  required = false,
  value,
  onChangeText,
  placeholder,
  error,
  helper,
  prefix,
  multiline = false,
  secureTextEntry = false,
  keyboardType,
  autoCapitalize = 'none',
  maxLength,
  disabled = false,
  textContentType,
  autoCorrect,
  returnKeyType,
  onSubmitEditing,
  trailing,
  accessibilityLabel,
  style,
}) {
  const [focused, setFocused] = useState(false)
  const showError = Boolean(error)

  return (
    <View style={[styles.wrap, style]}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.required}> *</Text> : null}
        </Text>
      ) : null}

      <View
        style={[
          styles.box,
          multiline && styles.boxMultiline,
          focused && !showError && styles.boxFocused,
          showError && styles.boxError,
          disabled && styles.boxDisabled,
        ]}
      >
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.gray[400]}
          multiline={multiline}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          maxLength={maxLength}
          editable={!disabled}
          textContentType={textContentType}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          selectionColor={colors.primary}
          style={[styles.input, multiline && styles.inputMultiline]}
          accessibilityLabel={accessibilityLabel ?? label}
        />
        {trailing}
      </View>

      {showError ? <Text style={styles.error}>{error}</Text> : null}
      {!showError && helper ? <Text style={styles.helper}>{helper}</Text> : null}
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
    marginBottom: 0,
  },
  required: {
    color: colors.danger,
  },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
  },
  boxMultiline: {
    minHeight: 96,
    alignItems: 'flex-start',
  },
  boxFocused: {
    borderColor: colors.primary,
    boxShadow: '0 0 0 3px rgba(255,107,53,0.12)',
  },
  boxError: {
    borderColor: colors.danger,
    boxShadow: '0 0 0 3px rgba(220,38,38,0.12)',
  },
  boxDisabled: {
    backgroundColor: colors.gray[50],
  },
  prefix: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.medium,
    color: colors.gray[500],
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.secondary,
    paddingVertical: 10,
  },
  inputMultiline: {
    minHeight: 78,
    textAlignVertical: 'top',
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