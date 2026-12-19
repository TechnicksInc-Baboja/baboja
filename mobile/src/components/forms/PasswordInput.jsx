import { Feather } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable } from 'react-native'

import { colors } from '../../theme'
import AppTextInput from './AppTextInput'

/**
 * PasswordInput — AppTextInput with a visibility eye/eye-off toggle.
 * Passwords remain obscured (`secureTextEntry`) until the user opts in.
 * Text stays in the field while correcting validation errors (controlled).
 */
export default function PasswordInput({
  label = 'Password',
  required = false,
  value,
  onChangeText,
  error,
  helper,
  placeholder = '••••••••',
  textContentType,
  returnKeyType,
  onSubmitEditing,
  accessibilityLabel,
  style,
}) {
  const [visible, setVisible] = useState(false)

  return (
    <AppTextInput
      label={label}
      required={required}
      value={value}
      onChangeText={onChangeText}
      error={error}
      helper={helper}
      placeholder={placeholder}
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      textContentType={textContentType}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
      accessibilityLabel={accessibilityLabel ?? label}
      style={style}
      trailing={
        <Pressable
          onPress={() => setVisible((current) => !current)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          accessibilityState={{ expanded: visible }}
          style={{ paddingLeft: 8 }}
        >
          <Feather
            name={visible ? 'eye-off' : 'eye'}
            size={17}
            color={colors.gray[500]}
          />
        </Pressable>
      }
    />
  )
}