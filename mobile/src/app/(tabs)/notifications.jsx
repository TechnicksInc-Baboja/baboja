import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import ScreenContainer from '../../components/layout/ScreenContainer'
import AppButton from '../../components/forms/AppButton'
import NotificationListItem from '../../components/notifications/NotificationListItem'
import NotificationDetailModal from '../../components/notifications/NotificationDetailModal'
import { fetchNotifications, markAllNotificationsRead, markNotificationRead, deleteNotification } from '../../services/api/handlers'
import { colors, spacing, typography } from '../../theme'
import { useNotificationBadge } from '../../context/NotificationBadgeContext'
import { useSession } from '../../context/SessionContext'
import { getNotificationRoute } from '../../utils/notifications'

const { fontFamily, sizes, weights } = typography

export default function NotificationsScreen() {
  const router = useRouter()
  const { role } = useSession()
  const { setUnreadCount } = useNotificationBadge()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [detail, setDetail] = useState(null)
  const [showDetail, setShowDetail] = useState(false)
  const [actionError, setActionError] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchNotifications({ role })
      .then((data) => {
        setNotifications(data)
        // Keep the tab-bar badge in step with what this screen just loaded
        // (mark-as-read, mark-all-read and delete all refresh through here).
        setUnreadCount(data.filter((n) => !n.is_read).length)
      })
      .catch((e) => setError(e.message || 'Failed to load notifications'))
      .finally(() => setLoading(false))
  }, [role, setUnreadCount])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  // Mark-read / delete failures must stay visible instead of vanishing as an
  // unhandled rejection; keep the list rendered and show the message above it.
  const runAction = useCallback((action) => {
    setActionError(null)
    action
      .then(() => load())
      .catch((e) => setActionError(e?.message || 'Could not update that notification.'))
  }, [load])

  const openNotification = (notification) => {
    const route = getNotificationRoute(notification)
    if (route) {
      if (!notification.is_read) {
        runAction(markNotificationRead(notification.id))
      }
      router.push(route)
      return
    }

    if (!notification.is_read) {
      runAction(markNotificationRead(notification.id))
    }
    setDetail(notification)
    setShowDetail(true)
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length
  const total = notifications.length

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <Text style={styles.title}>Notifications</Text>
        <Text style={styles.subtitle}>{total} notifications</Text>
        <DemoNotice text="Notifications come from your live account." />
      </View>
      {actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}
      <View style={styles.toolbar}>
        <AppButton
          title="Mark all as read"
          variant="outline"
          size="sm"
          onPress={() => runAction(markAllNotificationsRead({ role }))}
          disabled={unreadCount === 0}
        />
      </View>

      {loading ? (
        <LoadingView label="Loading notifications..." />
      ) : error ? (
        <ErrorView message={error} onRetry={load} />
      ) : notifications.length === 0 ? (
        <EmptyState icon="bell" title="No notifications yet" description="Your alerts will appear here." />
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <View style={styles.itemWrap}>
              <NotificationListItem
                notification={item}
                onPress={() => openNotification(item)}
                onMarkRead={() => {
                  runAction(markNotificationRead(item.id))
                }}
              />
            </View>
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}

      <NotificationDetailModal
        notification={detail}
        visible={showDetail}
        route={detail ? getNotificationRoute(detail) : null}
        onNavigate={(route) => {
          setShowDetail(false)
          setDetail(null)
          router.push(route)
        }}
        onClose={() => {
          setShowDetail(false)
          setDetail(null)
        }}
        onMarkRead={() => {
          if (detail && !detail.is_read) {
            runAction(markNotificationRead(detail.id))
          }
          setShowDetail(false)
          setDetail(null)
        }}
        onDelete={() => {
          if (detail) runAction(deleteNotification(detail.id))
          setShowDetail(false)
          setDetail(null)
        }}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  header: {
    gap: 6,
    marginBottom: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.xl,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[600],
  },
  actionError: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.danger,
    marginBottom: spacing[1],
  },
  toolbar: {
    alignItems: 'flex-start',
    marginBottom: spacing[2],
  },
  listContent: {
    gap: spacing[1],
    paddingBottom: spacing[4],
  },
  itemWrap: {
    marginBottom: spacing[1],
  },
})
