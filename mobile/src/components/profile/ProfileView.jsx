import React from 'react'
import { View, Text, StyleSheet, ScrollView } from 'react-native'
import Avatar from '../common/Avatar'
import Card from '../common/Card'
import DemoNotice from '../common/DemoNotice'
import LoadingView from '../feedback/LoadingView'
import ErrorView from '../feedback/ErrorView'
import EmptyState from '../feedback/EmptyState'
import ScoreBar from '../common/ScoreBar'
import RatingStars from '../common/RatingStars'
import ReviewCard from '../common/ReviewCard'
import { initials } from '../../utils/format'
import { colors } from '../../theme/colors'

export default function ProfileView({ kind = 'seller', profile, reviews = [], loading, error, onRetry }) {
  if (loading) return <LoadingView />
  if (error) return <ErrorView message={String(error)} onRetry={onRetry} />
  if (!profile) return <EmptyState title="Profile not found" />

  const name = kind === 'seller' ? (profile.business_name || `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Seller') : (`${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Buyer')
  const subtitle = kind === 'seller' && profile.business_description ? profile.business_description : (profile.email || '')
  const verified = profile.is_verified || profile.verification_status === 'verified'

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <DemoNotice text="This public profile and its reviews come from the live account." />
      <Card style={styles.headerCard}>
        <View style={styles.headerRow}>
          <Avatar initials={initials(name)} size={56} />
          <View style={styles.headerInfo}>
            <Text style={styles.name}>{name}</Text>
            {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
            {verified ? <Text style={styles.verified}>Verified</Text> : null}
          </View>
        </View>
      </Card>

      <Card style={styles.statsCard}>
        <Text style={styles.sectionTitle}>Stats</Text>
        <View style={styles.statsGrid}>
          {kind === 'buyer' ? (
            <>
              <Stat label="Orders placed" value={profile.total_orders_placed ?? 0} />
              <Stat label="Completed" value={profile.total_completed_orders ?? 0} />
              <Stat label="Disputes" value={profile.total_disputes ?? 0} />
              <Stat label="Reviews" value={profile.total_reviews ?? 0} />
            </>
          ) : (
            <>
              <Stat label="Completed" value={profile.total_completed_orders ?? 0} />
              <Stat label="Successful escrows" value={profile.total_successful_escrows ?? 0} />
              <Stat label="Disputes" value={profile.total_disputes ?? 0} />
              <Stat label="Reviews" value={profile.total_reviews ?? 0} />
            </>
          )}
        </View>
      </Card>

      <Card style={styles.scoresCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Trust & Ratings</Text>
          <RatingStars rating={profile.overall_rating} size={12} />
        </View>
        <ScoreBar label="Honesty" value={profile.honesty_score} />
        <ScoreBar label="Transparency" value={profile.transparency_score} />
        <ScoreBar label="Reliability" value={profile.reliability_score} />
        {typeof profile.positive_review_pct === 'number' ? <ScoreBar label="Positive reviews" value={profile.positive_review_pct / 20} max={5} percent={profile.positive_review_pct} variant="percent" /> : null}
        {typeof profile.trust_score === 'number' ? <ScoreBar label="Trust score" value={profile.trust_score / 20} max={5} percent={profile.trust_score} variant="percent" /> : null}
      </Card>

      <View style={styles.reviewsHeader}>
        <Text style={styles.sectionTitle}>Reviews</Text>
        <Text style={styles.meta}>{(reviews || []).length} items</Text>
      </View>
      {(reviews || []).length === 0 ? (
        <EmptyState title="No reviews yet" description="No reviews available for this profile." />
      ) : (
        reviews.map((r) => <ReviewCard key={r.id} review={r} />)
      )}
    </ScrollView>
  )
}

function Stat({ label, value }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { padding: 16 },
  headerCard: { marginBottom: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  headerInfo: { marginLeft: 12, flex: 1 },
  name: { fontSize: 16, fontWeight: '700', color: colors.gray[900] },
  subtitle: { fontSize: 12, color: colors.gray[700], marginTop: 2 },
  verified: { marginTop: 4, fontSize: 11, color: colors.success, fontWeight: '600' },
  statsCard: { marginBottom: 12 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.gray[900], marginBottom: 8 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { width: '48%', backgroundColor: colors.gray[50], padding: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  statValue: { fontSize: 16, fontWeight: '700', color: colors.gray[900] },
  statLabel: { fontSize: 11, color: colors.gray[600], marginTop: 2 },
  scoresCard: { marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  reviewsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  meta: { fontSize: 11, color: colors.gray[500] },
})
