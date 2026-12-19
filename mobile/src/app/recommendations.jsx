import { Feather } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useEffect, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import ConfirmDialog from '../components/common/ConfirmDialog'
import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import AppButton from '../components/forms/AppButton'
import ScreenContainer from '../components/layout/ScreenContainer'
import { useDiscoveryFlags } from '../context/DiscoveryContext'
import {
  fetchRecommendationPreferences,
  resetRecommendationPreferences,
  updateRecommendationPreferences,
} from '../services/api/discovery'
import { colors, radii, shadows, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography

const SIGNALS = [
  { key: 'detail_views', label: 'Demand views' },
  { key: 'saves', label: 'Saves' },
  { key: 'offers', label: 'Offers sent' },
  { key: 'category_selections', label: 'Category picks' },
  { key: 'searches', label: 'Searches' },
]

function formatResetDate(value) {
  if (!value) return 'This account has never reset its recommendation activity.'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Recommendation activity has been reset.' : `Last reset ${date.toLocaleString()}`
}

export default function RecommendationsScreen() {
  const router = useRouter()
  const { discoveryFlags } = useDiscoveryFlags()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [toggleLoading, setToggleLoading] = useState(false)
  const [notice, setNotice] = useState(null)
  const [resetVisible, setResetVisible] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetError, setResetError] = useState(null)

  useEffect(() => {
    let active = true
    fetchRecommendationPreferences()
      .then((result) => {
        if (active) setData(result)
      })
      .catch((loadError) => {
        if (active) setError(loadError?.message || 'Could not load your recommendation preferences.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [reload])

  const globallyEnabled = discoveryFlags.behavioural_personalisation_enabled !== false
    && data?.personalisation_globally_enabled !== false
  const enabled = Boolean(data?.personalisation_enabled) && globallyEnabled
  const busy = toggleLoading || resetLoading
  const interests = data?.interests ?? []
  const signals = data?.signals ?? {}

  const retry = () => {
    setLoading(true)
    setError(null)
    setData(null)
    setReload((value) => value + 1)
  }

  const toggle = async () => {
    if (!data || busy || !globallyEnabled) return
    setToggleLoading(true)
    setNotice(null)
    try {
      const next = await updateRecommendationPreferences({ personalisation_enabled: !enabled })
      setData(next)
      setNotice({
        tone: 'info',
        text: next.personalisation_enabled
          ? 'Personalisation is on. New activity shapes Explore and Reels again.'
          : 'Personalisation is off. Explore and Reels use neutral ordering.',
      })
    } catch (toggleError) {
      setNotice({ tone: 'error', text: toggleError?.message || 'Could not update personalisation.' })
    } finally {
      setToggleLoading(false)
    }
  }

  const openReset = () => {
    setResetError(null)
    setResetVisible(true)
  }

  const reset = async () => {
    if (busy) return
    setResetLoading(true)
    setResetError(null)
    setNotice(null)
    try {
      const next = await resetRecommendationPreferences()
      setData(next)
      setResetVisible(false)
      setNotice({
        tone: 'info',
        text: 'Recommendation activity cleared. Learning restarts from your next actions.',
      })
    } catch (resetFailure) {
      setResetError(resetFailure?.message || 'Could not reset recommendation preferences.')
    } finally {
      setResetLoading(false)
    }
  }

  return (
    <ScreenContainer edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Sparkles size={22} color={colors.primary} />
            <Text style={styles.title}>For You</Text>
          </View>
          <Text style={styles.subtitle}>
            Explore and Reels learn from what you view, save, search and offer on.
            Recent actions weigh more than old ones: interest halves every{' '}
            {data?.half_life_days ?? 14} days, and only the last {data?.window_days ?? 30} days count.
            A single action never locks you in.
          </Text>
          <AppButton
            title="Open Explore"
            variant="outline"
            size="sm"
            icon="compass"
            onPress={() => router.push('/explore')}
            style={styles.exploreButton}
          />
        </View>

        {!globallyEnabled ? (
          <EmptyState
            icon="sliders"
            title="Personalisation is paused"
            description="An administrator has paused behavioural personalisation. Explore and Reels still work with neutral ordering, and your saved activity is kept."
          />
        ) : loading ? (
          <View style={styles.loading} accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.loadingText}>Loading your preferences…</Text>
          </View>
        ) : error ? (
          <ErrorView message={error} onRetry={retry} />
        ) : data ? (
          <>
            <View style={styles.card}>
              <View style={styles.cardRow}>
                <View style={styles.cardCopy}>
                  <Text style={styles.cardTitle}>Personalised recommendations</Text>
                  <Text style={styles.cardText}>
                    When on, your activity adjusts the order of Explore sections and the Reels feed.
                    Turning it off stops new learning and hides your current interests; nothing is deleted until you reset.
                  </Text>
                </View>
                <Switch
                  value={enabled}
                  onValueChange={toggle}
                  disabled={busy}
                  accessibilityRole="switch"
                  accessibilityLabel="Personalised recommendations"
                  trackColor={{ false: colors.gray[200], true: colors.primaryLight }}
                  thumbColor={enabled ? colors.primary : colors.white}
                  ios_backgroundColor={colors.gray[200]}
                />
              </View>
              <Text style={styles.meta}>{formatResetDate(data.reset_at)}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>What we have learned</Text>
              {interests.length === 0 ? (
                <Text style={styles.emptyText}>
                  No interests yet. Browse a few demands or search for something you need.
                </Text>
              ) : (
                <View style={styles.interestList}>
                  {interests.map((interest) => (
                    <View key={interest.category_id} style={styles.interestChip}>
                      <Text style={styles.interestName}>{interest.name}</Text>
                      <Text style={styles.interestScore}>{interest.score}</Text>
                    </View>
                  ))}
                </View>
              )}
              <View style={styles.signals}>
                {SIGNALS.map((signal) => (
                  <View key={signal.key} style={styles.signal}>
                    <Text style={styles.signalValue}>{signals[signal.key] ?? 0}</Text>
                    <Text style={styles.signalLabel}>{signal.label}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={[styles.card, styles.resetCard]}>
              <View style={styles.cardRow}>
                <View style={styles.cardCopy}>
                  <Text style={styles.cardTitle}>Reset recommendation activity</Text>
                  <Text style={styles.cardText}>
                    Removes the views, saves, searches and event records used for personalisation.
                    Follows, offers and orders stay untouched.
                  </Text>
                </View>
              </View>
              <AppButton
                title="Reset activity"
                variant="danger"
                size="sm"
                icon="rotate-ccw"
                onPress={openReset}
                disabled={busy}
                style={styles.resetButton}
              />
            </View>
          </>
        ) : null}

        {notice ? (
          <View
            style={[styles.notice, notice.tone === 'error' && styles.noticeError]}
            accessibilityRole={notice.tone === 'error' ? 'alert' : 'status'}
          >
            <Feather
              name={notice.tone === 'error' ? 'alert-circle' : 'info'}
              size={16}
              color={notice.tone === 'error' ? colors.danger : colors.primary}
            />
            <Text style={[styles.noticeText, notice.tone === 'error' && styles.noticeTextError]}>
              {notice.text}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        visible={resetVisible}
        title="Reset recommendation activity?"
        message="Clear the activity used to personalise Explore and Reels? Follows, offers and orders are kept."
        confirmLabel="Reset activity"
        variant="danger"
        onConfirm={reset}
        onCancel={() => setResetVisible(false)}
        loading={resetLoading}
        error={resetError}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.page,
    paddingBottom: spacing[4],
    gap: spacing[3],
  },
  header: {
    gap: spacing[1],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: 20,
    color: colors.gray[600],
  },
  exploreButton: {
    alignSelf: 'flex-start',
    marginTop: spacing[1],
  },
  loading: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing[1],
  },
  loadingText: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[500],
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[2],
    gap: spacing[2],
    ...shadows.sm,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  cardText: {
    marginTop: 6,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[600],
  },
  meta: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
  },
  emptyText: {
    marginTop: 6,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[500],
  },
  interestList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  interestChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryLight,
  },
  interestName: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.primaryDark,
  },
  interestScore: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    color: colors.primary,
  },
  signals: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
    paddingTop: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  signal: {
    width: '29%',
    minWidth: 78,
    gap: 3,
  },
  signalValue: {
    fontFamily,
    fontSize: 19,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  signalLabel: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
  },
  resetCard: {
    borderColor: colors.danger,
  },
  resetButton: {
    alignSelf: 'flex-start',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1],
    backgroundColor: colors.primaryLight,
    borderRadius: radii.md,
    padding: spacing[2],
  },
  noticeError: {
    backgroundColor: '#FEF2F2',
  },
  noticeText: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.primaryDark,
  },
  noticeTextError: {
    color: colors.danger,
  },
})
