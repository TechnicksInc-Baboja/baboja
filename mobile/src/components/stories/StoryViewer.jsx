import { useEffect, useMemo, useState } from 'react'
import { Feather } from '@expo/vector-icons'
import { VideoView, useVideoPlayer } from 'expo-video'
import { useRouter } from 'expo-router'
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import Avatar from '../common/Avatar'
import { markStoryViewed, reactToStory, hideStory } from '../../services/api/stories'
import { absoluteMediaUrl } from '../../services/api/uploads'
import { timeAgo } from '../../utils/format'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography
const REACTIONS = [
  { key: 'like', icon: 'heart', label: 'Like' },
  { key: 'interested', icon: 'star', label: 'Interested' },
  { key: 'celebrate', icon: 'award', label: 'Celebrate' },
]

function expiryText(value) {
  const expiresAt = Date.parse(value)
  if (!Number.isFinite(expiresAt)) return ''
  const hours = Math.ceil((expiresAt - Date.now()) / (60 * 60 * 1000))
  if (hours <= 0) return 'Expiring soon'
  if (hours === 1) return 'Expires in about 1 hour'
  return `Expires in about ${hours} hours`
}

function StoryVideo({ uri }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true
    instance.muted = false
  })

  return (
    <VideoView
      player={player}
      style={styles.video}
      contentFit="contain"
      nativeControls
      allowsPictureInPicture={false}
    />
  )
}

export default function StoryViewer({
  visible,
  stories,
  initialStoryId,
  onClose,
  onViewed,
  onReaction,
  onHidden,
}) {
  const router = useRouter()
  const [activeId, setActiveId] = useState(() => String(initialStoryId ?? stories[0]?.id ?? ''))
  const [actionBusy, setActionBusy] = useState(false)
  const [error, setError] = useState(null)

  const matchedIndex = stories.findIndex((story) => String(story.id) === String(activeId))
  const activeIndex = matchedIndex >= 0 ? matchedIndex : 0
  const story = stories[activeIndex] ?? null
  const storyId = story?.id
  const isMine = !!story?.is_mine

  useEffect(() => {
    if (!visible || !storyId || isMine) return undefined
    let active = true
    markStoryViewed(storyId)
      .then((result) => {
        if (active) onViewed?.(storyId, result)
      })
      .catch(() => {})
    return () => { active = false }
  }, [visible, storyId, isMine, onViewed])

  const media = useMemo(() => story?.media?.[0] ?? null, [story])
  const mediaUri = media?.url ? absoluteMediaUrl(media.url) : ''

  const goTo = (index) => {
    const next = stories[index]
    if (!next) return
    setError(null)
    setActiveId(String(next.id))
  }

  const handleReaction = async (reaction) => {
    if (!story || isMine || actionBusy) return
    setActionBusy(true)
    setError(null)
    try {
      const result = await reactToStory(story.id, story.my_reaction === reaction ? null : reaction)
      onReaction?.(story.id, result)
    } catch (actionError) {
      setError(actionError?.message || 'Could not update your reaction.')
    } finally {
      setActionBusy(false)
    }
  }

  const handleHide = async () => {
    if (!story || isMine || actionBusy) return
    setActionBusy(true)
    setError(null)
    try {
      await hideStory(story.id)
      onHidden?.(story.id)
      if (stories.length > 1) goTo(activeIndex < stories.length - 1 ? activeIndex + 1 : activeIndex - 1)
      else onClose?.()
    } catch (actionError) {
      setError(actionError?.message || 'Could not hide this Story.')
    } finally {
      setActionBusy(false)
    }
  }

  const openDemand = () => {
    if (!story?.demand?.id) return
    onClose?.()
    router.push(`/buyer-requests/${story.demand.id}`)
  }

  if (!visible || !story) return null

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel="Close Story"
          >
            <Feather name="x" size={21} color={colors.secondary} />
          </Pressable>
          <View style={styles.creator}>
            <Avatar
              name={story.creator_name}
              uri={story.creator_avatar ? absoluteMediaUrl(story.creator_avatar) : null}
              size={38}
            />
            <View style={styles.creatorCopy}>
              <Text style={styles.creatorName} numberOfLines={1}>{story.creator_name}</Text>
              <Text style={styles.creatorMeta} numberOfLines={1}>
                {timeAgo(story.created_at)}{expiryText(story.expires_at) ? ` · ${expiryText(story.expires_at)}` : ''}
              </Text>
            </View>
          </View>
          <Text style={styles.position}>{activeIndex + 1}/{stories.length}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {mediaUri && media?.media_type === 'image' ? (
            <Image
              source={{ uri: mediaUri }}
              style={styles.image}
              resizeMode="contain"
              accessibilityLabel="Story image"
            />
          ) : null}
          {mediaUri && media?.media_type === 'video' ? (
            <StoryVideo key={mediaUri} uri={mediaUri} />
          ) : null}
          {!mediaUri ? (
            <View style={styles.textOnly}>
              <Feather name="message-circle" size={28} color={colors.primary} />
              <Text style={styles.textOnlyLabel}>Buyer Story</Text>
            </View>
          ) : null}

          {story.body ? <Text style={styles.body}>{story.body}</Text> : null}

          {story.demand?.id ? (
            <Pressable
              onPress={openDemand}
              style={({ pressed }) => [styles.demandCard, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`View linked demand: ${story.demand.title}`}
            >
              <View style={styles.demandIcon}>
                <Feather name="briefcase" size={18} color={colors.primary} />
              </View>
              <View style={styles.demandCopy}>
                <Text style={styles.demandEyebrow}>Linked demand</Text>
                <Text style={styles.demandTitle} numberOfLines={2}>{story.demand.title}</Text>
                <Text style={styles.demandMeta}>
                  {story.demand.status_display || story.demand.status}
                  {story.demand.location ? ` · ${story.demand.location}` : ''}
                </Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.gray[400]} />
            </Pressable>
          ) : null}

          <View style={styles.counts}>
            <Text style={styles.countText}>{story.view_count ?? 0} views</Text>
            <Text style={styles.countText}>{story.reaction_count ?? 0} reactions</Text>
          </View>
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>

        <View style={styles.footer}>
          <View style={styles.navigation}>
            <Pressable
              onPress={() => goTo(activeIndex - 1)}
              disabled={activeIndex <= 0 || actionBusy}
              style={[styles.navButton, (activeIndex <= 0 || actionBusy) && styles.disabled]}
              accessibilityRole="button"
              accessibilityLabel="Previous Story"
              accessibilityState={{ disabled: activeIndex <= 0 || actionBusy }}
            >
              <Feather name="chevron-left" size={18} color={colors.gray[600]} />
              <Text style={styles.navText}>Previous</Text>
            </Pressable>
            <Pressable
              onPress={() => goTo(activeIndex + 1)}
              disabled={activeIndex >= stories.length - 1 || actionBusy}
              style={[styles.navButton, (activeIndex >= stories.length - 1 || actionBusy) && styles.disabled]}
              accessibilityRole="button"
              accessibilityLabel="Next Story"
              accessibilityState={{ disabled: activeIndex >= stories.length - 1 || actionBusy }}
            >
              <Text style={styles.navText}>Next</Text>
              <Feather name="chevron-right" size={18} color={colors.gray[600]} />
            </Pressable>
          </View>

          {!isMine ? (
            <View style={styles.actions}>
              {REACTIONS.map((reaction) => {
                const active = story.my_reaction === reaction.key
                return (
                  <Pressable
                    key={reaction.key}
                    onPress={() => handleReaction(reaction.key)}
                    disabled={actionBusy}
                    style={[styles.actionButton, active && styles.actionActive]}
                    accessibilityRole="button"
                    accessibilityLabel={active ? `Remove ${reaction.label} reaction` : reaction.label}
                    accessibilityState={{ selected: active, disabled: actionBusy }}
                  >
                    <Feather name={reaction.icon} size={19} color={active ? colors.primary : colors.gray[600]} />
                    <Text style={[styles.actionText, active && styles.actionTextActive]}>{reaction.label}</Text>
                  </Pressable>
                )
              })}
              <Pressable
                onPress={handleHide}
                disabled={actionBusy}
                style={styles.actionButton}
                accessibilityRole="button"
                accessibilityLabel="Hide this Story"
                accessibilityState={{ disabled: actionBusy }}
              >
                <Feather name="eye-off" size={19} color={colors.gray[600]} />
                <Text style={styles.actionText}>Hide</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  header: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  creator: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  creatorCopy: { flex: 1, minWidth: 0 },
  creatorName: { fontFamily, fontSize: 13, fontWeight: weights.bold, color: colors.secondary },
  creatorMeta: { fontFamily, fontSize: 10.5, color: colors.gray[500], marginTop: 2 },
  position: { fontFamily, fontSize: 11, color: colors.gray[500], paddingRight: spacing[2] },
  content: { padding: spacing[4], gap: spacing[4], paddingBottom: spacing[5] },
  image: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radii.lg,
    backgroundColor: colors.gray[100],
  },
  video: { width: '100%', aspectRatio: 4 / 3, borderRadius: radii.lg, backgroundColor: colors.secondary },
  textOnly: {
    minHeight: 160,
    borderRadius: radii.lg,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  textOnlyLabel: { fontFamily, fontSize: 13, fontWeight: weights.semibold, color: colors.primary },
  body: { fontFamily, fontSize: sizes.md, color: colors.secondary, lineHeight: 24 },
  demandCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  demandIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  demandCopy: { flex: 1, minWidth: 0 },
  demandEyebrow: { fontFamily, fontSize: 10, fontWeight: weights.semibold, color: colors.primary },
  demandTitle: { fontFamily, fontSize: 13, fontWeight: weights.semibold, color: colors.secondary, marginTop: 2 },
  demandMeta: { fontFamily, fontSize: 10.5, color: colors.gray[500], marginTop: 3 },
  counts: { flexDirection: 'row', gap: spacing[4] },
  countText: { fontFamily, fontSize: 11, color: colors.gray[500] },
  error: { fontFamily, fontSize: 12, color: colors.danger },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing[3],
    paddingTop: spacing[2],
    paddingBottom: spacing[2],
    gap: spacing[2],
    backgroundColor: colors.white,
  },
  navigation: { flexDirection: 'row', gap: spacing[2] },
  navButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  navText: { fontFamily, fontSize: 11, fontWeight: weights.semibold, color: colors.gray[700] },
  disabled: { opacity: 0.4 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  actionButton: {
    minWidth: 56,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radii.sm,
    paddingHorizontal: 4,
  },
  actionActive: { backgroundColor: colors.primaryLight },
  actionText: { fontFamily, fontSize: 9.5, color: colors.gray[600] },
  actionTextActive: { color: colors.primary, fontWeight: weights.semibold },
  pressed: { opacity: 0.8 },
})
