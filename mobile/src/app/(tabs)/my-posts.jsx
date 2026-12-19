import { Redirect, router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import ConfirmDialog from '../../components/common/ConfirmDialog'
import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import OwnerPostCardSkeleton from '../../components/feedback/OwnerPostCardSkeleton'
import AppButton from '../../components/forms/AppButton'
import OwnerPostCard from '../../components/marketplace/OwnerPostCard'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import { deleteMyRequest, fetchMyRequests, toggleMyRequestPause } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes } = typography

function displayName(user) {
  return user?.name || user?.email || 'your account'
}

/**
 * My Posts — the buyer's own requests, mirroring the website's
 * BuyerRequests index page ("My Posts"). Lists the signed-in buyer's requests
 * with owner actions backed by the API.
 */
export default function MyPostsScreen() {
  const { user, isBuyer } = useSession()
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [togglingId, setTogglingId] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    fetchMyRequests()
      .then(setRequests)
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  useFocusEffect(
    useCallback(() => {
      if (!isBuyer) return undefined
      load()
    }, [isBuyer, load])
  )

  const handleTogglePause = useCallback(async (post) => {
    setActionError(null)
    setTogglingId(post.id)
    try {
      const updated = await toggleMyRequestPause(post.id)
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)))
    } catch (err) {
      setActionError(err?.message ?? 'Failed to update the listing.')
    } finally {
      setTogglingId(null)
    }
  }, [])

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setActionError(null)
    try {
      await deleteMyRequest(deleteTarget)
      setRequests((prev) => prev.filter((r) => r.id !== deleteTarget))
      setDeleteTarget(null)
    } catch (err) {
      setActionError(err?.message ?? 'Failed to delete request.')
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget])

  const openDetail = useCallback((id) => {
    router.push(`/buyer-requests/${id}`)
  }, [])

  const header = (
    <View style={styles.header}>
      <Text style={styles.heading}>Manage your posted demands.</Text>
      <DemoNotice
        style={styles.demoNotice}
        text={`You are viewing ${displayName(user)}’s live requests.`}
      />
      <AppButton
        title="New Request"
        size="md"
        fullWidth
        icon="plus"
        onPress={() => router.push('/buyer-requests/create')}
        style={styles.newBtn}
        accessibilityLabel="Create a new buyer request"
      />
    </View>
  )

  if (!isBuyer) return <Redirect href="/dashboard" />

  return (
    <ScreenContainer edges={['left', 'right']}>
      {actionError && !deleteTarget ? (
        <Text style={styles.actionError}>{actionError}</Text>
      ) : null}
      <FlatList
        data={requests}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item, index }) => (
          <OwnerPostCard
            post={item}
            index={index}
            onPress={openDetail}
            onEdit={(id) => router.push(`/buyer-requests/create?id=${id}`)}
            onDelete={setDeleteTarget}
            onTogglePause={handleTogglePause}
            onOffers={openDetail}
            toggling={togglingId === item.id}
            deleteDisabled={item.status !== 'open'}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <OwnerPostCardSkeleton count={3} />
          ) : error ? (
            <ErrorView message="We couldn’t load your requests right now." onRetry={load} />
          ) : (
            <EmptyState
              icon="file-text"
              title="No requests yet"
              description="Create your first buyer request to start receiving offers from sellers."
              actionLabel="Create Request"
              onAction={() => router.push('/buyer-requests/create')}
            />
          )
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        showsVerticalScrollIndicator={false}
      />

      <ConfirmDialog
        visible={Boolean(deleteTarget)}
        title="Delete Request"
        message="Are you sure you want to delete this request? This cannot be undone. All associated offers will also be removed."
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        error={actionError}
        onConfirm={handleDelete}
        onCancel={() => { setDeleteTarget(null); setActionError(null) }}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  actionError: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.danger,
    marginHorizontal: spacing[2],
    marginBottom: spacing[1],
  },
  listContent: {
    paddingBottom: spacing[4],
  },
  header: {
    marginBottom: spacing[1],
  },
  heading: {
    fontFamily,
    fontSize: 13.5,
    color: colors.gray[600],
    marginTop: spacing[1],
  },
  demoNotice: {
    marginTop: spacing[1],
  },
  newBtn: {
    marginTop: spacing[1],
    borderRadius: radii.pill,
  },
})