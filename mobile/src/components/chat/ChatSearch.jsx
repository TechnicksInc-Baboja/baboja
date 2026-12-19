import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'

import { colors, spacing, typography } from '../../theme'

const { fontFamily, sizes } = typography

/** Search field for the chat conversation list. */
export default function ChatSearch({ value, onChangeText, onClear, placeholder = 'Search people, requests or messages' }) {
  return (
    <View style={styles.wrap}>
      <Feather name="search" size={16} color={colors.gray[400]} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.gray[400]}
        style={styles.input}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel="Search conversations"
        accessibilityRole="search"
      />
      {value ? (
        <Pressable
          onPress={onClear}
          style={styles.clear}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <Feather name="x" size={12} color={colors.gray[600]} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontFamily,
    fontSize: sizes.xs + 1,
    color: colors.secondary,
  },
  clear: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.gray[200],
    alignItems: 'center',
    justifyContent: 'center',
  },
})
