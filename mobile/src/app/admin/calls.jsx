import { Feather } from '@expo/vector-icons'
import { Stack, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import ErrorView from '../../components/feedback/ErrorView'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import {
  createAdminCallRestriction,
  fetchAdminCallDetail,
  fetchAdminCallOverview,
  fetchAdminCalls,
  fetchAdminCallRestrictions,
  liftAdminCallRestriction,
} from '../../services/api/adminCalls'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography
const PERIODS = [
  { label: '7d', value: '7' },
  { label: '30d', value: '30' },
  { label: '90d', value: '90' },
  { label: 'All', value: 'all' },
]
const STATUSES = ['', 'ringing', 'connected', 'ended', 'missed', 'declined', 'busy', 'failed', 'cancelled']

function dateLabel(value) {
  return value ? new Date(value).toLocaleString() : '—'
}

function durationLabel(value) {
  const total = Math.max(0, Number(value) || 0)
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`
}

function name(user) {
  return user?.name || user?.email || 'Unknown user'
}

function Metric({ label, value, icon, tone }) {
  return (
    <View style={styles.metric}>
      <View style={[styles.metricIcon, styles[`metricIcon_${tone}`]]}>
        <Feather name={icon} size={16} color={colors.white} />
      </View>
      <View style={styles.metricCopy}>
        <Text style={styles.metricValue}>{value ?? 0}</Text>
        <Text style={styles.metricLabel}>{label}</Text>
      </View>
    </View>
  )
}

function CallDetail({ call, onClose }) {
  if (!call) return null
  const payments = call.contact_payment_references || []
  const audit = call.permission_events || []

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modal}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Call #{call.id}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close call details">
              <Feather name="x" size={22} color={colors.gray[600]} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalContent}>
            <Text style={styles.sectionTitle}>Participants and context</Text>
            <Text style={styles.detailText}>Buyer: {name(call.buyer)} · #{call.buyer?.id}</Text>
            <Text style={styles.detailText}>Seller: {name(call.seller)} · #{call.seller?.id}</Text>
            <Text style={styles.detailText}>Initiator: {name(call.initiator)} → {name(call.recipient)}</Text>
            <Text style={styles.detailText}>{call.mode === 'video' ? 'Video' : 'Voice'} · {call.status}</Text>
            <Text style={styles.detailText}>Conversation #{call.conversation_id}</Text>
            <Text style={styles.detailText}>Demand: {call.demand?.title || '—'}</Text>
            <Text style={styles.detailText}>Started: {dateLabel(call.created_at)}</Text>
            <Text style={styles.detailText}>Duration: {durationLabel(call.duration_seconds)}</Text>
            <Text style={styles.detailText}>End reason: {call.end_reason || '—'}</Text>

            <Text style={styles.sectionTitle}>Contact-fee payment references</Text>
            {payments.length ? payments.map((payment, index) => (
              <View key={`${payment.reference}-${index}`} style={styles.detailCard}>
                <Text style={styles.detailStrong}>{name(payment.payer)} · ₦{payment.amount}</Text>
                <Text style={styles.detailText}>Reference: {payment.reference}</Text>
                <Text style={styles.detailText}>
                  {payment.payment_status} · Verified {payment.verified ? 'yes' : 'no'} · Valid at call {payment.valid_at_call ? 'yes' : 'no'}
                </Text>
                {payment.invalidated_at ? <Text style={styles.detailText}>Invalidated: {dateLabel(payment.invalidated_at)}</Text> : null}
                <Text style={styles.detailMeta}>{dateLabel(payment.activated_at)} – {dateLabel(payment.expires_at)}</Text>
              </View>
            )) : <Text style={styles.muted}>No payment reference was recorded.</Text>}

            <Text style={styles.sectionTitle}>Permission audit</Text>
            {audit.length ? audit.map((event) => (
              <View key={event.id} style={styles.detailCard}>
                <Text style={styles.detailStrong}>{event.action || 'Call permission'} · {event.status}</Text>
                <Text style={styles.detailText}>{event.code}{event.reason ? ` · ${event.reason}` : ''}</Text>
                <Text style={styles.detailMeta}>{event.actor || 'System'} · {dateLabel(event.created_at)}</Text>
              </View>
            )) : <Text style={styles.muted}>No permission audit events found.</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

export default function AdminCallsScreen() {
  const { user } = useSession()
  const [overview, setOverview] = useState(null)
  const [calls, setCalls] = useState([])
  const [restrictions, setRestrictions] = useState([])
  const [selected, setSelected] = useState(null)
  const [days, setDays] = useState('30')
  const [mode, setMode] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [searchText, setSearchText] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [userId, setUserId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)

  const load = useCallback(async () => {
    if (!user?.isStaff) {
      setLoading(false)
      setError('Call monitoring is available to staff accounts only.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [nextOverview, callPage, restrictionPage] = await Promise.all([
        fetchAdminCallOverview(days),
        fetchAdminCalls({
          page,
          page_size: 25,
          mode,
          status: statusFilter,
          search,
        }),
        fetchAdminCallRestrictions(),
      ])
      setOverview(nextOverview)
      setCalls(callPage.results || [])
      setHasNext(Boolean(callPage.next))
      setRestrictions(restrictionPage.results || [])
    } catch (loadError) {
      setError(loadError.message || 'Unable to load call monitoring data.')
    } finally {
      setLoading(false)
    }
  }, [days, mode, page, search, statusFilter, user?.isStaff])

  useFocusEffect(useCallback(() => { load() }, [load]))

  const openCall = async (id) => {
    setError('')
    try {
      setSelected(await fetchAdminCallDetail(id))
    } catch (loadError) {
      setError(loadError.message || 'Unable to load call details.')
    }
  }

  const applyRestriction = async () => {
    if (!userId || reason.trim().length < 4) return
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await createAdminCallRestriction({
        user_id: Number(userId),
        reason: reason.trim(),
      })
      setUserId('')
      setReason('')
      setNotice('Calling restriction applied. Active calls were ended.')
      await load()
    } catch (actionError) {
      setError(actionError.message || 'Unable to apply calling restriction.')
    } finally {
      setWorking(false)
    }
  }

  const liftRestriction = async (id) => {
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await liftAdminCallRestriction(id)
      setNotice('Calling restriction lifted.')
      await load()
    } catch (actionError) {
      setError(actionError.message || 'Unable to lift calling restriction.')
    } finally {
      setWorking(false)
    }
  }

  const summary = overview?.summary || {}
  const canManage = Boolean(overview?.can_manage_restrictions)

  return (
    <ScreenContainer scroll>
      <Stack.Screen options={{ title: 'Call monitoring' }} />
      {error ? <ErrorView message={error} onRetry={load} /> : null}
      {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
      {loading && !overview ? (
        <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.muted}>Loading call monitoring…</Text></View>
      ) : overview ? (
        <>
          <Text style={styles.description}>Call activity, access decisions, and account restrictions.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.periods}>
            {PERIODS.map((period) => (
              <Pressable
                key={period.value}
                onPress={() => { setPage(1); setDays(period.value) }}
                style={[styles.period, days === period.value && styles.periodActive]}
              >
                <Text style={[styles.periodText, days === period.value && styles.periodTextActive]}>{period.label}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={styles.metricGrid}>
            <Metric label="Total calls" value={summary.total_calls} icon="phone" tone="blue" />
            <Metric label="Voice calls" value={summary.voice_calls} icon="phone" tone="green" />
            <Metric label="Video calls" value={summary.video_calls} icon="video" tone="purple" />
            <Metric label="Completed" value={summary.completed_calls} icon="check-circle" tone="green" />
            <Metric label="Missed" value={summary.missed_calls} icon="clock" tone="amber" />
            <Metric label="Failed" value={summary.failed_calls} icon="alert-circle" tone="red" />
            <Metric label="Active now" value={summary.active_calls} icon="phone-call" tone="purple" />
            <Metric label="Access rejections" value={summary.contact_access_rejections} icon="slash" tone="amber" />
          </View>
          <Text style={styles.durationSummary}>
            Average completed call: {durationLabel(Math.round(summary.average_duration_seconds || 0))}
            {' · '}{summary.users_with_call_restrictions || 0} users restricted
          </Text>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Activity by date</Text>
            {(overview.activity_by_date || []).length === 0 ? (
              <Text style={styles.muted}>No call activity for this period.</Text>
            ) : overview.activity_by_date.map((day) => (
              <View key={day.date} style={styles.activityRow}>
                <Text style={styles.activityDate}>{new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
                <Text style={styles.activityCount}>{day.calls} calls</Text>
                {day.contact_access_rejections > 0 ? (
                  <Text style={styles.activityReject}>{day.contact_access_rejections} rejected</Text>
                ) : null}
              </View>
            ))}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Call records</Text>
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              onSubmitEditing={() => { setPage(1); setSearch(searchText.trim()) }}
              returnKeyType="search"
              placeholder="Search participant, email, or ID"
              placeholderTextColor={colors.gray[500]}
              style={styles.input}
            />
            <Pressable style={styles.searchButton} onPress={() => { setPage(1); setSearch(searchText.trim()) }}>
              <Feather name="search" size={15} color={colors.white} />
              <Text style={styles.searchButtonText}>Search</Text>
            </Pressable>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {[['', 'All types'], ['audio', 'Voice'], ['video', 'Video']].map(([value, label]) => (
                <Pressable key={value || 'all'} onPress={() => { setPage(1); setMode(value) }} style={[styles.filterChip, mode === value && styles.filterChipActive]}>
                  <Text style={[styles.filterText, mode === value && styles.filterTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {STATUSES.map((value) => (
                <Pressable key={value || 'all'} onPress={() => { setPage(1); setStatusFilter(value) }} style={[styles.filterChip, statusFilter === value && styles.filterChipActive]}>
                  <Text style={[styles.filterText, statusFilter === value && styles.filterTextActive]}>{value || 'All statuses'}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {calls.length ? calls.map((call) => (
              <Pressable key={call.id} onPress={() => openCall(call.id)} style={({ pressed }) => [styles.callRow, pressed && styles.pressed]}>
                <View style={styles.callIcon}>
                  <Feather name={call.mode === 'video' ? 'video' : 'phone'} size={17} color={colors.primary} />
                </View>
                <View style={styles.callCopy}>
                  <Text style={styles.callTitle} numberOfLines={1}>{name(call.initiator)} → {name(call.recipient)}</Text>
                  <Text style={styles.callMeta}>{call.mode === 'video' ? 'Video' : 'Voice'} · {call.status} · #{call.id}</Text>
                  <Text style={styles.callMeta}>Demand: {call.demand?.title || `Conversation #${call.conversation_id}`}</Text>
                  <Text style={styles.callMeta}>{dateLabel(call.created_at)} · {durationLabel(call.duration_seconds)}</Text>
                </View>
                <Feather name="chevron-right" size={17} color={colors.gray[400]} />
              </Pressable>
            )) : <Text style={styles.muted}>No calls found.</Text>}
            <View style={styles.pagination}>
              <Pressable disabled={page <= 1 || loading} onPress={() => setPage((value) => value - 1)} style={styles.pageButton}>
                <Text style={styles.pageText}>Previous</Text>
              </Pressable>
              <Text style={styles.pageText}>Page {page}</Text>
              <Pressable disabled={!hasNext || loading} onPress={() => setPage((value) => value + 1)} style={styles.pageButton}>
                <Text style={styles.pageText}>Next</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Calling restrictions</Text>
              <Text style={styles.muted}>{summary.users_with_call_restrictions || 0} active</Text>
            </View>
            <Text style={styles.muted}>Applying a restriction prevents new calls and ends any active call.</Text>
            {canManage ? (
              <View style={styles.restrictionForm}>
                <TextInput
                  value={userId}
                  onChangeText={setUserId}
                  keyboardType="number-pad"
                  placeholder="User ID"
                  placeholderTextColor={colors.gray[500]}
                  style={styles.input}
                />
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  placeholder="Reason for restriction"
                  placeholderTextColor={colors.gray[500]}
                  style={styles.input}
                />
                <Pressable disabled={working || !userId || reason.trim().length < 4} onPress={applyRestriction} style={[styles.actionButton, (working || !userId || reason.trim().length < 4) && styles.buttonDisabled]}>
                  <Text style={styles.actionButtonText}>{working ? 'Applying…' : 'Restrict user'}</Text>
                </Pressable>
              </View>
            ) : null}
            {restrictions.length ? restrictions.map((restriction) => (
              <View key={restriction.id} style={styles.restrictionRow}>
                <View style={styles.callCopy}>
                  <Text style={styles.callTitle}>{restriction.user_name} · #{restriction.user_id}</Text>
                  <Text style={styles.callMeta}>{restriction.user_email}</Text>
                  <Text style={styles.callMeta}>{restriction.reason}</Text>
                  <Text style={styles.callMeta}>Expires {dateLabel(restriction.expires_at)}</Text>
                </View>
                {canManage ? (
                  <Pressable disabled={working} onPress={() => liftRestriction(restriction.id)} style={styles.liftButton}>
                    <Text style={styles.liftText}>Lift</Text>
                  </Pressable>
                ) : null}
              </View>
            )) : <Text style={styles.muted}>No active calling restrictions.</Text>}
          </View>
        </>
      ) : null}
      <CallDetail call={selected} onClose={() => setSelected(null)} />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  description: { marginBottom: spacing[2], color: colors.gray[600], fontFamily, fontSize: sizes.sm },
  periods: { gap: spacing[1], paddingVertical: spacing[1], marginBottom: spacing[1] },
  period: { paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.full, backgroundColor: colors.white },
  periodActive: { backgroundColor: colors.primary },
  periodText: { color: colors.gray[600], fontFamily, fontSize: sizes.xs, fontWeight: weights.semibold },
  periodTextActive: { color: colors.white },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1], marginVertical: spacing[1] },
  metric: { width: '48%', minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: spacing[1], padding: spacing[1], borderRadius: radii.md, backgroundColor: colors.white },
  metricIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
  metricIcon_blue: { backgroundColor: colors.info },
  metricIcon_green: { backgroundColor: colors.success },
  metricIcon_purple: { backgroundColor: colors.escrow.lock },
  metricIcon_amber: { backgroundColor: colors.warning },
  metricIcon_red: { backgroundColor: colors.danger },
  metricCopy: { flex: 1 },
  metricValue: { color: colors.secondary, fontFamily, fontSize: sizes.lg, fontWeight: weights.bold },
  metricLabel: { color: colors.gray[600], fontFamily, fontSize: sizes.xs - 1 },
  durationSummary: { marginVertical: spacing[1], color: colors.gray[600], fontFamily, fontSize: sizes.xs },
  section: { padding: spacing[2], marginTop: spacing[2], borderRadius: radii.md, backgroundColor: colors.white },
  sectionTitle: { marginBottom: spacing[1], color: colors.secondary, fontFamily, fontSize: sizes.md, fontWeight: weights.bold },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], paddingVertical: spacing[1], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray[200] },
  activityDate: { flex: 1, color: colors.gray[700], fontFamily, fontSize: sizes.xs },
  activityCount: { color: colors.secondary, fontFamily, fontSize: sizes.xs, fontWeight: weights.semibold },
  activityReject: { color: colors.warning, fontFamily, fontSize: sizes.xs - 1 },
  input: { paddingHorizontal: spacing[2], paddingVertical: spacing[1], marginTop: spacing[1], borderWidth: 1, borderColor: colors.gray[300], borderRadius: radii.sm, color: colors.secondary, fontFamily, fontSize: sizes.sm },
  searchButton: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[1], padding: spacing[1], marginTop: spacing[1], borderRadius: radii.sm, backgroundColor: colors.primary },
  searchButtonText: { color: colors.white, fontFamily, fontSize: sizes.sm, fontWeight: weights.semibold },
  filterRow: { gap: spacing[1], paddingVertical: spacing[1] },
  filterChip: { paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.full, backgroundColor: colors.gray[100] },
  filterChipActive: { backgroundColor: colors.primaryLight },
  filterText: { color: colors.gray[600], fontFamily, fontSize: sizes.xs, textTransform: 'capitalize' },
  filterTextActive: { color: colors.primary, fontWeight: weights.bold },
  callRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], paddingVertical: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray[200] },
  callIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radii.full, backgroundColor: colors.primaryLight },
  callCopy: { flex: 1, gap: 3 },
  callTitle: { color: colors.secondary, fontFamily, fontSize: sizes.sm, fontWeight: weights.semibold },
  callMeta: { color: colors.gray[600], fontFamily, fontSize: sizes.xs - 1 },
  pagination: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing[1] },
  pageButton: { paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  pageText: { color: colors.primary, fontFamily, fontSize: sizes.xs, fontWeight: weights.semibold },
  restrictionForm: { marginVertical: spacing[1] },
  actionButton: { alignItems: 'center', padding: spacing[2], marginTop: spacing[1], borderRadius: radii.sm, backgroundColor: colors.danger },
  actionButtonText: { color: colors.white, fontFamily, fontSize: sizes.sm, fontWeight: weights.bold },
  buttonDisabled: { opacity: 0.45 },
  restrictionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], paddingVertical: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray[200] },
  liftButton: { paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radii.sm, backgroundColor: colors.gray[100] },
  liftText: { color: colors.primary, fontFamily, fontSize: sizes.xs, fontWeight: weights.bold },
  loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[1], padding: spacing[4] },
  muted: { color: colors.gray[600], fontFamily, fontSize: sizes.xs, paddingVertical: spacing[1] },
  notice: { padding: spacing[2], marginBottom: spacing[1], borderRadius: radii.sm, backgroundColor: colors.successBg, color: colors.successDark, fontFamily, fontSize: sizes.xs },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  modal: { maxHeight: '90%', padding: spacing[2], borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, backgroundColor: colors.white },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: spacing[1], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.gray[200] },
  modalTitle: { color: colors.secondary, fontFamily, fontSize: sizes.lg, fontWeight: weights.bold },
  modalContent: { paddingBottom: spacing[4] },
  detailText: { paddingVertical: 2, color: colors.gray[700], fontFamily, fontSize: sizes.xs },
  detailStrong: { color: colors.secondary, fontFamily, fontSize: sizes.sm, fontWeight: weights.bold },
  detailMeta: { marginTop: 3, color: colors.gray[500], fontFamily, fontSize: sizes.xs - 1 },
  detailCard: { padding: spacing[2], marginBottom: spacing[1], borderRadius: radii.sm, backgroundColor: colors.gray[50] },
  pressed: { opacity: 0.72 },
})
