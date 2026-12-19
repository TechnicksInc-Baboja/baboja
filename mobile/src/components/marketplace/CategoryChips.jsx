import { Feather } from '@expo/vector-icons'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography

// Category icon/colour per index — mirrors the website's AllDemandsRight
// ICON_MAP/COLORS (icon then accent pair for each popular category).
const ICONS = ['monitor', 'laptop', 'package', 'printer', 'box', 'code', 'settings', 'more-horizontal']
const ACCENTS = [
  { bg: '#FFF7ED', color: '#EA580C' },
  { bg: '#EFF6FF', color: '#2563EB' },
  { bg: '#FFFBEB', color: '#D97706' },
  { bg: '#FAF5FF', color: '#7C3AED' },
  { bg: '#FFF0EB', color: '#FF6B35' },
  { bg: '#F0FDF4', color: '#16a34a' },
  { bg: '#F8F9FA', color: '#6C757D' },
  { bg: '#F1F5F9', color: '#475569' },
]

/**
 * CategoryChips — horizontally scrolling category shortcuts (the website's
 * "Popular Categories" list / right-panel chips). Accent + icon indexed per
 * category position. `onSelect` receives the category ID; `selected` marks
 * the active chip (browse screen), `headerLink` shows a trailing "View all".
 */
export default function CategoryChips({ categories, onSelect, selected, onViewAll, style }) {
  return (
    <View style={style}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      >
        {categories.map((category, i) => {
          const name = category.name ?? category
          const value = category.id ?? name
          const sub = category.count != null ? `${category.count} demand${category.count !== 1 ? 's' : ''}` : null
          const icon = ICONS[i % ICONS.length]
          const accent = ACCENTS[i % ACCENTS.length]
          const active = String(selected) === String(value)
          return (
            <Pressable
              key={value}
              onPress={() => onSelect(String(value))}
              accessibilityRole="button"
              accessibilityLabel={`Browse ${name} category`}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.chipPressed,
              ]}
            >
              <View style={[styles.iconBox, { backgroundColor: accent.bg }]}>
                <Feather name={icon} size={14} color={accent.color} />
              </View>
              <View style={styles.chipText}>
                <Text style={[styles.name, active && styles.nameActive]} numberOfLines={1}>
                  {name}
                </Text>
                {sub ? <Text style={styles.sub}>{sub}</Text> : null}
              </View>
            </Pressable>
          )
        })}
        {onViewAll ? (
          <Pressable
            onPress={onViewAll}
            accessibilityRole="button"
            accessibilityLabel="View all categories"
            style={({ pressed }) => [styles.viewAll, pressed && styles.chipPressed]}
          >
            <Text style={styles.viewAllText}>View all</Text>
            <Feather name="arrow-right" size={14} color={colors.primary} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    gap: spacing[1],
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: 8,
    paddingHorizontal: 10,
    maxWidth: 190,
  },
  chipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  chipPressed: {
    opacity: 0.85,
  },
  iconBox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    minWidth: 0,
  },
  name: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.gray[800],
  },
  nameActive: {
    color: colors.primaryDark,
  },
  sub: {
    fontFamily,
    fontSize: 10.5,
    color: colors.gray[500],
    marginTop: 1,
  },
  viewAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    alignSelf: 'center',
  },
  viewAllText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
})