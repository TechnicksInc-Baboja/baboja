import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'

import { colors, radii, shadows, spacing, typography } from '../../theme'

const { fontFamily, sizes } = typography

/**
 * SearchBar — the website's search input (.bd-search-bar / .sr-search-bar):
 * a white rounded field with a search icon and an optional clear button.
 * Controlled, with submit on return key.
 */
export default function SearchBar({
  value,
  onChangeText,
  onSubmit,
  onClear,
  placeholder = 'Search demands — product name, category, keyword, location…',
  autoFocus = false,
  style,
}) {
  return (
    <View style={[styles.wrap, style]}>
      <Feather name="search" size={16} color={colors.gray[500]} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.gray[400]}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={autoFocus}
        accessibilityLabel="Search demands"
        accessibilityRole="search"
      />
      {value ? (
        <Pressable
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Feather name="x" size={16} color={colors.gray[400]} />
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
    backgroundColor: colors.white,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[2],
    height: 44,
    ...shadows.sm,
  },
  input: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[800],
    paddingVertical: 0,
  },
})