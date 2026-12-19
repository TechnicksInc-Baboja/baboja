import { Feather } from '@expo/vector-icons'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

function categoryPath(category, categories) {
  const byId = new Map(categories.map((item) => [String(item.id), item]))
  const path = []
  const visited = new Set()
  let current = category
  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id))
    path.unshift(current.name)
    current = current.parent ? byId.get(String(current.parent)) : null
  }
  return path.join(' / ')
}

const URGENCY_OPTIONS = [
  { label: 'Any', value: '' },
  { label: 'Urgent', value: 'urgent' },
  { label: 'High', value: 'high' },
  { label: 'Medium', value: 'medium' },
  { label: 'Low', value: 'low' },
]

const POSTED_OPTIONS = [
  { label: 'Any time', value: '' },
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: 'week' },
  { label: 'Last 30 days', value: 'month' },
]

// Website's FilterSheet analogue (mobile): a bottom sheet rather than a
// slide-in filter column. Pure filter *presentation* — the parent owns the
// `filters` object and applies them to the demand search endpoint.
export default function FilterSheet({ visible, onClose, filters, onChange, onClear, categories = [], categoryError }) {
  const insets = useSafeAreaInsets()

  const update = (partial) => onChange({ ...filters, ...partial })

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close filters" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Filters</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close filters">
              <Feather name="x" size={20} color={colors.gray[500]} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.group}>
              <Text style={styles.label}>Category</Text>
              <View style={styles.chipsWrap}>
                <OptionChip label="All" active={!filters.category} onPress={() => update({ category: '' })} />
                {categories.map((c) => (
                  <OptionChip
                    key={c.id}
                    label={categoryPath(c, categories)}
                    active={String(filters.category) === String(c.id)}
                    onPress={() => update({ category: String(c.id) })}
                  />
                ))}
              </View>
              {categoryError ? <Text style={styles.error} accessibilityRole="alert">{categoryError}</Text> : null}
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>Location</Text>
              <TextInput
                style={styles.input}
                value={filters.location}
                onChangeText={(text) => update({ location: text })}
                placeholder="City, State — e.g. Ikeja, Lagos"
                placeholderTextColor={colors.gray[400]}
                autoCorrect={false}
                accessibilityLabel="Filter by location"
              />
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>Budget range (₦)</Text>
              <View style={styles.rangeRow}>
                <TextInput
                  style={[styles.input, styles.rangeInput]}
                  value={filters.budgetMin}
                  onChangeText={(text) => update({ budgetMin: text.replace(/[^0-9.]/g, '') })}
                  placeholder="Min"
                  placeholderTextColor={colors.gray[400]}
                  keyboardType="numeric"
                  accessibilityLabel="Minimum budget"
                />
                <Text style={styles.dash}>–</Text>
                <TextInput
                  style={[styles.input, styles.rangeInput]}
                  value={filters.budgetMax}
                  onChangeText={(text) => update({ budgetMax: text.replace(/[^0-9.]/g, '') })}
                  placeholder="Max"
                  placeholderTextColor={colors.gray[400]}
                  keyboardType="numeric"
                  accessibilityLabel="Maximum budget"
                />
              </View>
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>Urgency</Text>
              <View style={styles.chipsWrap}>
                {URGENCY_OPTIONS.map((option) => (
                  <OptionChip
                    key={option.value || 'any'}
                    label={option.label}
                    active={filters.urgency === option.value}
                    onPress={() => update({ urgency: option.value })}
                  />
                ))}
              </View>
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>Posted</Text>
              <View style={styles.chipsWrap}>
                {POSTED_OPTIONS.map((option) => (
                  <OptionChip
                    key={option.value || 'any'}
                    label={option.label}
                    active={filters.postedTime === option.value}
                    onPress={() => update({ postedTime: option.value })}
                  />
                ))}
              </View>
            </View>

            <View style={styles.footer}>
              <Pressable
                style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                onPress={onClear}
                accessibilityRole="button"
                accessibilityLabel="Clear all filters"
              >
                <Feather name="x-circle" size={15} color={colors.gray[600]} />
                <Text style={styles.clearText}>Clear all filters</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Apply filters"
              >
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

function OptionChip({ label, active, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [styles.optionChip, active && styles.optionChipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.optionText, active && styles.optionTextActive]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(30, 41, 59, 0.45)',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing[1],
    maxHeight: '82%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.gray[200],
    alignSelf: 'center',
    marginTop: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[3],
    paddingTop: spacing[2],
    paddingBottom: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  body: {
    paddingHorizontal: spacing[3],
    paddingTop: spacing[1],
    paddingBottom: spacing[3],
  },
  group: {
    marginBottom: spacing[3],
  },
  label: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.gray[700],
    marginBottom: 8,
  },
  error: {
    fontFamily,
    fontSize: 12,
    color: colors.danger,
    marginTop: spacing[1],
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.gray[100],
    borderWidth: 1,
    borderColor: colors.gray[200],
  },
  optionChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  optionText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
  optionTextActive: {
    color: colors.white,
    fontWeight: weights.semibold,
  },
  pressed: {
    opacity: 0.85,
  },
  input: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[800],
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    height: 42,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rangeInput: {
    flex: 1,
  },
  dash: {
    fontFamily,
    fontSize: 14,
    color: colors.gray[400],
  },
  footer: {
    flexDirection: 'row',
    gap: spacing[2],
    marginTop: spacing[1],
  },
  clearBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  clearText: {
    fontFamily,
    fontSize: 13.5,
    fontWeight: weights.semibold,
    color: colors.gray[600],
  },
  doneBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  doneText: {
    fontFamily,
    fontSize: 13.5,
    fontWeight: weights.semibold,
    color: colors.white,
  },
})