import { useCallback, useRef, useState } from 'react'
import { Feather } from '@expo/vector-icons'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useFocusEffect } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'

import Avatar from '../common/Avatar'
import StoryComposer from './StoryComposer'
import StoryViewer from './StoryViewer'
import { fetchMatchedStories, fetchStoryFeed } from '../../services/api/stories'
import { absoluteMediaUrl } from '../../services/api/uploads'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography
const STORY_RING_COLORS = [colors.primary, '#f59e0b', colors.primaryDark]
const VIEWED_RING_COLORS = [colors.gray[300], colors.gray[400], colors.gray[300]]
// Preserve a new Story if Browse unmounts before the cached feed includes it.
let sessionCreatedStory = null

export default function StoryTray({
  isBuyer = false,
  isSeller = false,
  user = null,
}) {
  const [stories, setStories] = useState([])
  const [enabled, setEnabled] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [viewerId, setViewerId] = useState(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const requestId = useRef(0)
  const createdStoryRef = useRef(null)
  const isAuthenticated = !!user
  const userId = user?.id

  const loadStories = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setError(null)
    try {
      const feed = isSeller ? await fetchMatchedStories() : await fetchStoryFeed()
      if (currentRequest !== requestId.current) return
      setEnabled(feed.enabled)

      const createdStory = createdStoryRef.current || sessionCreatedStory
      const createdStoryActive = createdStory
        && String(createdStory.creator_id) === String(userId)
        && Date.parse(createdStory.expires_at) > Date.now()
      const createdStoryInFeed = createdStoryActive && feed.stories.some((story) => (
        String(story.id) === String(createdStory.id)
      ))
      if (createdStory && (!createdStoryActive || createdStoryInFeed)) {
        createdStoryRef.current = null
        sessionCreatedStory = null
      }
      const createdStoryMissing = !isSeller && createdStoryActive && !createdStoryInFeed
      setStories(createdStoryMissing ? [createdStory, ...feed.stories] : feed.stories)
    } catch (loadError) {
      if (currentRequest === requestId.current) {
        setError(loadError?.message || 'Could not load Stories.')
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false)
    }
  }, [isSeller, userId])

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || (!isBuyer && !isSeller)) return undefined
      loadStories()
      return undefined
    }, [isAuthenticated, isBuyer, isSeller, loadStories]),
  )

  const handleViewed = useCallback((storyId, result) => {
    setStories((current) => current.map((story) => (
      String(story.id) === String(storyId)
        ? { ...story, is_viewed: true, view_count: result?.view_count ?? story.view_count }
        : story
    )))
  }, [])

  const handleReaction = useCallback((storyId, result) => {
    setStories((current) => current.map((story) => (
      String(story.id) === String(storyId)
        ? {
            ...story,
            my_reaction: result?.my_reaction ?? null,
            reaction_count: result?.reaction_count ?? story.reaction_count,
          }
        : story
    )))
  }, [])

  const handleHidden = useCallback((storyId) => {
    setStories((current) => current.filter((story) => String(story.id) !== String(storyId)))
  }, [])

  const handleCreated = useCallback((story) => {
    if (!story?.id) return
    createdStoryRef.current = story
    sessionCreatedStory = story
    setStories((current) => [
      story,
      ...current.filter((item) => String(item.id) !== String(story.id)),
    ])
    setComposerOpen(false)
    setViewerId(String(story.id))
  }, [])

  if (!isAuthenticated || (!isBuyer && !isSeller) || enabled === false) return null

  const selectedStory = stories.find((story) => String(story.id) === String(viewerId))

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>
            {isSeller ? 'Stories matched to you' : 'Post a buyer Story'}
          </Text>
          <Text style={styles.subtitle}>
            {isSeller
              ? 'Only Stories from demands the matching system sent you.'
              : 'Share a photo, video or update with one of your approved demands.'}
          </Text>
        </View>
      </View>

      {loading && stories.length === 0 && enabled === null ? (
        <View style={styles.statusRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.statusText}>
            {isSeller ? 'Loading matched Stories…' : 'Loading Stories…'}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.messageCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={loadStories} accessibilityRole="button" style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {isSeller && !loading && !error && stories.length === 0 ? (
        <View style={styles.messageCard}>
          <Feather name="layers" size={20} color={colors.gray[400]} />
          <Text style={styles.emptyText}>No active Stories for demands matched to you yet.</Text>
        </View>
      ) : null}

      {isBuyer || stories.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.storyRow}
        >
          {isBuyer ? (
            <Pressable
              onPress={() => setComposerOpen(true)}
              style={styles.storyButton}
              accessibilityRole="button"
              accessibilityLabel="Add Story"
            >
              <View style={styles.createRing}>
                <Avatar
                  name={user.name || user.username || user.email}
                  uri={user.avatar ? absoluteMediaUrl(user.avatar) : null}
                  size={52}
                  style={styles.avatar}
                />
                <View style={styles.plusBadge}>
                  <Feather name="plus" size={13} color={colors.white} />
                </View>
              </View>
              <Text style={styles.storyName}>Add story</Text>
            </Pressable>
          ) : null}

          {stories.map((story) => {
            const viewed = !!story.is_viewed
            const storyName = story.is_mine
              ? 'Your story'
              : story.creator_name?.split(' ')[0] || 'Buyer'
            return (
              <Pressable
                key={story.id}
                onPress={() => setViewerId(String(story.id))}
                style={styles.storyButton}
                accessibilityRole="button"
                accessibilityLabel={story.is_mine ? 'Open your Story' : `Open Story from ${story.creator_name}`}
              >
                <LinearGradient
                  colors={viewed ? VIEWED_RING_COLORS : STORY_RING_COLORS}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.ring}
                >
                  <Avatar
                    name={story.creator_name}
                    uri={story.creator_avatar ? absoluteMediaUrl(story.creator_avatar) : null}
                    size={52}
                    style={styles.avatar}
                  />
                </LinearGradient>
                <Text style={styles.storyName} numberOfLines={2}>{storyName}</Text>
                {isSeller ? <Text style={styles.matchLabel}>System match</Text> : null}
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}

      {isBuyer && composerOpen ? (
        <StoryComposer
          visible
          onClose={() => setComposerOpen(false)}
          onCreated={handleCreated}
        />
      ) : null}

      <StoryViewer
        key={viewerId || 'closed'}
        visible={!!selectedStory}
        stories={stories}
        initialStoryId={viewerId}
        onClose={() => setViewerId(null)}
        onViewed={handleViewed}
        onReaction={handleReaction}
        onHidden={handleHidden}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    marginTop: spacing[3],
    marginBottom: spacing[3],
    padding: spacing[3],
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontFamily, fontSize: 14, fontWeight: weights.bold, color: colors.secondary },
  subtitle: { fontFamily, fontSize: 11, color: colors.gray[500], lineHeight: 16, marginTop: 3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingTop: spacing[3] },
  statusText: { fontFamily, fontSize: 11, color: colors.gray[500] },
  messageCard: {
    marginTop: spacing[3],
    padding: spacing[3],
    borderRadius: radii.md,
    backgroundColor: colors.gray[50],
    alignItems: 'center',
    gap: spacing[2],
  },
  emptyText: { fontFamily, fontSize: 11.5, color: colors.gray[500], textAlign: 'center', lineHeight: 17 },
  errorText: { fontFamily, fontSize: 11.5, color: colors.danger, textAlign: 'center' },
  retryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing[3] },
  retryText: { fontFamily, fontSize: 12, fontWeight: weights.semibold, color: colors.primary },
  storyRow: { gap: spacing[2], paddingTop: spacing[3], paddingRight: spacing[1] },
  storyButton: { width: 78, alignItems: 'center' },
  createRing: {
    width: 64,
    height: 64,
    padding: 3,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gray[200],
    position: 'relative',
  },
  plusBadge: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.white,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    width: 64,
    height: 64,
    padding: 3,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatar: {
    borderWidth: 2,
    borderColor: colors.white,
  },
  storyName: {
    fontFamily,
    fontSize: 10.5,
    fontWeight: weights.semibold,
    color: colors.secondary,
    textAlign: 'center',
    marginTop: spacing[1],
    lineHeight: 14,
  },
  matchLabel: { fontFamily, fontSize: 9, color: colors.primary, marginTop: 2 },
})
