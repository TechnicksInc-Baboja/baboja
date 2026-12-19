import { useEffect, useRef, useState } from 'react'
import { VideoView, useVideoPlayer } from 'expo-video'
import { LinearGradient } from 'expo-linear-gradient'
import { Feather } from '@expo/vector-icons'
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Avatar from '../common/Avatar'
import { absoluteMediaUrl } from '../../services/api/uploads'
import {
  createReelComment,
  fetchReelCommentAccess,
  fetchReelComments,
  likeReel,
  purchaseReelCommentAccess,
  saveReel,
  shareReel,
  unlikeReel,
  unsaveReel,
} from '../../services/api/reels'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

const TAP_SEQUENCE_MS = 280
const DOUBLE_TAP_WINDOW_MS = Platform.OS === 'ios' ? 360 : TAP_SEQUENCE_MS
const ACTION_RAIL_ESTIMATED_HEIGHT = 264

function ReelVideo({
  uri,
  active,
  muted,
  paused,
  fullScreen,
  onTogglePaused,
  onToggleMute,
  onLike,
  onToggleFullScreen,
}) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true
    instance.muted = muted
  })
  const [playbackError, setPlaybackError] = useState('')
  const tapCount = useRef(0)
  const firstTapAt = useRef(0)
  const tapTimer = useRef(null)
  const [heartScale] = useState(() => new Animated.Value(0.65))
  const [heartOpacity] = useState(() => new Animated.Value(0))

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      setPlaybackError(status === 'error' ? 'This Reel could not be played. Try refreshing.' : '')
    })
    // expo-video exposes mute as an imperative player control.
    // eslint-disable-next-line react-hooks/immutability
    player.muted = muted
    if (active && !paused) player.play()
    else player.pause()
    return () => {
      subscription.remove()
      player.pause()
    }
  }, [active, muted, paused, player])

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current)
  }, [])

  const showLikeAnimation = () => {
    heartScale.setValue(0.65)
    heartOpacity.setValue(1)
    Animated.parallel([
      Animated.spring(heartScale, {
        toValue: 1.15,
        useNativeDriver: true,
        speed: 22,
        bounciness: 7,
      }),
      Animated.sequence([
        Animated.delay(180),
        Animated.timing(heartOpacity, {
          toValue: 0,
          duration: 420,
          useNativeDriver: true,
        }),
      ]),
    ]).start()
  }

  const handleTap = () => {
    const now = Date.now()
    if (tapCount.current === 0) firstTapAt.current = now
    tapCount.current += 1
    if (tapTimer.current) clearTimeout(tapTimer.current)

    if (tapCount.current === 1) {
      tapTimer.current = setTimeout(() => {
        tapCount.current = 0
        onTogglePaused()
      }, DOUBLE_TAP_WINDOW_MS)
      return
    }

    if (tapCount.current === 2) {
      if (Platform.OS === 'ios' && now - firstTapAt.current > TAP_SEQUENCE_MS) {
        tapCount.current = 0
        if (onLike()) showLikeAnimation()
        return
      }
      tapTimer.current = setTimeout(() => {
        tapCount.current = 0
        if (onLike()) showLikeAnimation()
      }, TAP_SEQUENCE_MS)
      return
    }

    tapCount.current = 0
    onToggleFullScreen()
  }

  const videoView = (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit={fullScreen ? 'contain' : 'cover'}
      nativeControls={false}
      surfaceType="textureView"
    />
  )

  return (
    <View style={StyleSheet.absoluteFill}>
      {videoView}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleTap}
        accessibilityRole="button"
        accessibilityLabel="Tap to pause or play, double tap to like, triple tap for full screen"
      />
      {paused ? (
        <View pointerEvents="none" style={styles.pausedIcon}>
          <Feather name="play" size={fullScreen ? 36 : 30} color={colors.white} />
        </View>
      ) : null}
      {playbackError ? (
        <View pointerEvents="none" style={styles.playbackError}>
          <Text style={styles.playbackErrorText}>{playbackError}</Text>
        </View>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.fullScreenHeart,
          { opacity: heartOpacity, transform: [{ scale: heartScale }] },
        ]}
      >
        <Feather name="heart" size={86} color={colors.white} />
      </Animated.View>
    </View>
  )
}

export default function ReelCard({
  reel,
  active,
  shouldMount,
  muted,
  onToggleMute,
  height,
  onOpenDemand,
  onUpdate,
  fullScreen = false,
  onToggleFullScreen,
  commentAccessFee,
  commentAccessHours,
  sellerReelDurationHours,
}) {
  const [paused, setPaused] = useState(false)
  const liked = Boolean(reel.my_like)
  const likeCount = reel.like_count ?? 0
  const saved = Boolean(reel.my_save)
  const saveCount = reel.save_count ?? 0
  const shareCount = reel.share_count ?? 0
  const commentCount = reel.comment_count ?? 0
  const [actionError, setActionError] = useState('')
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comments, setComments] = useState([])
  const [commentText, setCommentText] = useState('')
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentSubmitting, setCommentSubmitting] = useState(false)
  const [commentAccessLoading, setCommentAccessLoading] = useState(false)
  const [commentAccess, setCommentAccess] = useState(null)
  const [commentError, setCommentError] = useState('')
  const [actionRailHeight, setActionRailHeight] = useState(ACTION_RAIL_ESTIMATED_HEIGHT)
  const insets = useSafeAreaInsets()
  const demand = reel.demand ?? {}
  const videoUrl = absoluteMediaUrl(reel.video_url)
  const thumbnailUrl = absoluteMediaUrl(reel.thumbnail_url)
  const canOpenDemand = Boolean(demand.is_open)
  const isMine = Boolean(reel.is_mine)
  const effectiveCommentAccessFee = commentAccess?.fee ?? commentAccessFee
  const effectiveCommentAccessHours = commentAccess?.duration_hours ?? commentAccessHours
  const preferredActionRailBottom = fullScreen ? insets.bottom + 188 : 178
  const minimumActionRailBottom = fullScreen ? insets.bottom + spacing[1] : spacing[1]
  const fittedActionRailBottom = height - actionRailHeight - spacing[1]
  const actionRailBottom = Platform.OS === 'android'
    ? Math.min(
      preferredActionRailBottom,
      Math.max(minimumActionRailBottom, fittedActionRailBottom),
    )
    : preferredActionRailBottom
  const compactActionRail = !fullScreen
    && Platform.OS === 'android'
    && actionRailBottom < preferredActionRailBottom

  const handleLike = async () => {
    if (isMine) return
    const next = !liked
    const optimisticCount = Math.max(0, likeCount + (next ? 1 : -1))
    onUpdate?.(reel.id, { my_like: next, like_count: optimisticCount })
    setActionError('')
    try {
      const response = next ? await likeReel(reel.id) : await unlikeReel(reel.id)
      const nextCount = response?.like_count ?? optimisticCount
      onUpdate?.(reel.id, { my_like: next, like_count: nextCount })
    } catch (error) {
      onUpdate?.(reel.id, { my_like: liked, like_count: likeCount })
      setActionError(error?.message || 'Could not update your like.')
    }
  }

  const handleDoubleTapLike = () => {
    if (isMine || liked) return false
    handleLike()
    return true
  }

  const handleSave = async () => {
    const next = !saved
    const optimisticCount = Math.max(0, saveCount + (next ? 1 : -1))
    onUpdate?.(reel.id, { my_save: next, save_count: optimisticCount })
    setActionError('')
    try {
      const response = next ? await saveReel(reel.id) : await unsaveReel(reel.id)
      const nextCount = response?.save_count ?? optimisticCount
      onUpdate?.(reel.id, { my_save: next, save_count: nextCount })
    } catch (error) {
      onUpdate?.(reel.id, { my_save: saved, save_count: saveCount })
      setActionError(error?.message || 'Could not update saved Reels.')
    }
  }

  const handleShare = async () => {
    const title = demand.title || reel.caption || reel.creator_name || 'Reel'
    try {
      const result = await Share.share({
        title,
        message: reel.caption || title,
        url: videoUrl,
      })
      if (result?.action === Share.dismissedAction) return
      const response = await shareReel(reel.id)
      const nextCount = response?.share_count ?? shareCount + 1
      onUpdate?.(reel.id, { share_count: nextCount })
    } catch (error) {
      setActionError(error?.message || 'Could not share this Reel.')
    }
  }

  const openComments = async () => {
    setCommentsOpen(true)
    setCommentsLoading(true)
    setCommentError('')
    try {
      const [result, access] = await Promise.all([
        fetchReelComments(reel.id),
        reel.is_mine || reel.creator_is_seller
          ? Promise.resolve({ has_access: true })
          : fetchReelCommentAccess(),
      ])
      setComments(result?.results ?? [])
      const nextCount = result?.count ?? reel.comment_count ?? 0
      onUpdate?.(reel.id, { comment_count: nextCount })
      setCommentAccess(access)
    } catch (error) {
      setCommentError(error?.message || 'Could not load Reel comments.')
    } finally {
      setCommentsLoading(false)
    }
  }

  const unlockComments = async () => {
    setCommentAccessLoading(true)
    setCommentError('')
    try {
      setCommentAccess(await purchaseReelCommentAccess())
    } catch (error) {
      setCommentError(error?.message || 'Could not unlock Reel comments.')
    } finally {
      setCommentAccessLoading(false)
    }
  }

  const submitComment = async () => {
    const content = commentText.trim()
    if (!content) return
    setCommentSubmitting(true)
    setCommentError('')
    try {
      const created = await createReelComment(reel.id, content)
      setComments((current) => [created, ...current])
      const nextCount = created.comment_count ?? commentCount + 1
      onUpdate?.(reel.id, { comment_count: nextCount })
      setCommentText('')
    } catch (error) {
      if (error?.status === 402) setCommentAccess({ has_access: false })
      setCommentError(error?.message || 'Could not post your comment.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const actionRail = (
    <View style={[
      styles.actionRail,
      fullScreen && styles.fullScreenActionRail,
      { bottom: actionRailBottom },
    ]} onLayout={(event) => {
      const nextHeight = Math.ceil(event.nativeEvent.layout.height)
      if (nextHeight !== actionRailHeight) setActionRailHeight(nextHeight)
    }}>
      <Pressable
        onPress={handleLike}
        disabled={isMine}
        accessibilityRole="button"
        accessibilityLabel="Like Reel"
        accessibilityState={{ selected: liked, disabled: isMine }}
        style={({ pressed }) => [styles.actionButton, liked && styles.actionButtonActive, pressed && styles.pressed]}
      >
        <View style={[styles.actionIcon, liked && styles.actionIconActive]}>
          <Feather name="thumbs-up" size={18} color={colors.white} />
        </View>
        <Text style={styles.actionLabel}>Like</Text>
        <Text style={styles.actionCount}>{likeCount}</Text>
      </Pressable>
      <Pressable
        onPress={openComments}
        accessibilityRole="button"
        accessibilityLabel="Comment on Reel"
        style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
      >
        <View style={styles.actionIcon}>
          <Feather name="message-circle" size={18} color={colors.white} />
        </View>
        <Text style={styles.actionLabel}>Comment</Text>
        <Text style={styles.actionCount}>{commentCount}</Text>
      </Pressable>
      <Pressable
        onPress={handleSave}
        accessibilityRole="button"
        accessibilityLabel={saved ? 'Remove saved Reel' : 'Save Reel'}
        accessibilityState={{ selected: saved }}
        style={({ pressed }) => [styles.actionButton, saved && styles.actionButtonActive, pressed && styles.pressed]}
      >
        <View style={[styles.actionIcon, saved && styles.actionIconActive]}>
          <Feather name="bookmark" size={18} color={colors.white} />
        </View>
        <Text style={styles.actionLabel}>Save</Text>
        <Text style={styles.actionCount}>{saveCount}</Text>
      </Pressable>
      <Pressable
        onPress={handleShare}
        accessibilityRole="button"
        accessibilityLabel="Share Reel"
        style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
      >
        <View style={styles.actionIcon}>
          <Feather name="share-2" size={18} color={colors.white} />
        </View>
        <Text style={styles.actionLabel}>Share</Text>
        <Text style={styles.actionCount}>{shareCount}</Text>
      </Pressable>
    </View>
  )

  return (
    <View style={[styles.slide, fullScreen && styles.fullScreenSlide, { height }]}>
      {shouldMount && videoUrl ? (
        <ReelVideo
          uri={videoUrl}
          active={active}
          muted={muted}
          paused={paused}
          fullScreen={fullScreen}
          onTogglePaused={() => setPaused((value) => !value)}
          onToggleMute={onToggleMute}
          onLike={handleDoubleTapLike}
          onToggleFullScreen={onToggleFullScreen}
        />
      ) : thumbnailUrl ? (
        <Image source={{ uri: thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.videoPlaceholder]}>
          <Feather name="film" size={36} color="rgba(255,255,255,.55)" />
        </View>
      )}

      <LinearGradient
        colors={['rgba(10,14,22,.58)', 'transparent', 'rgba(10,14,22,.88)']}
        locations={[0, 0.4, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={[styles.creator, fullScreen && styles.fullScreenCreator, fullScreen && { top: insets.top + 64 }]}>
        <Avatar
          name={reel.is_mine ? 'You' : reel.creator_name}
          uri={reel.creator_avatar || undefined}
          size={38}
        />
        <View style={styles.creatorCopy}>
          <Text style={styles.creatorName} numberOfLines={1}>
            {reel.is_mine ? 'Your Reel' : reel.creator_name || 'Buyer'}
          </Text>
          <Text style={styles.creatorMeta} numberOfLines={1}>
            {reel.creator_is_seller ? 'Seller showcase' : 'Buyer'}
            {demand.category_name ? ` · ${demand.category_name}` : ''}
          </Text>
        </View>
      </View>

      <Pressable
        onPress={onToggleMute}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute Reels' : 'Mute Reels'}
        style={({ pressed }) => [
          fullScreen ? styles.fullScreenMute : styles.muteButton,
          fullScreen && { top: insets.top + 12 },
          pressed && styles.pressed,
        ]}
      >
        <Feather name={muted ? 'volume-x' : 'volume-2'} size={17} color={colors.white} />
      </Pressable>

      {fullScreen ? (
        <Pressable
          onPress={onToggleFullScreen}
          accessibilityRole="button"
          accessibilityLabel="Exit full screen"
          style={({ pressed }) => [
            styles.fullScreenClose,
            { top: insets.top + 12 },
            pressed && styles.pressed,
          ]}
        >
          <Feather name="x" size={22} color={colors.white} />
        </Pressable>
      ) : null}

      {actionRail}

      <View style={[styles.bottom, (fullScreen || compactActionRail) && styles.bottomWithActionRail, fullScreen && {
        bottom: insets.bottom + spacing[2],
      }]}>
        {actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}
        {reel.caption ? <Text style={styles.caption}>{reel.caption}</Text> : null}
        {reel.demand ? <View style={styles.demandCard}>
          <View style={styles.demandCopy}>
            <Text style={styles.demandLabel}>LINKED BUYER DEMAND</Text>
            <Text style={styles.demandTitle} numberOfLines={2}>
              {demand.title || 'Buyer demand'}
            </Text>
            <Text style={styles.demandMeta} numberOfLines={1}>
              {demand.status_display || 'Open'}
              {demand.location ? ` · ${demand.location}` : ''}
              {!canOpenDemand ? ' · no longer accepting offers' : ''}
            </Text>
          </View>
          <Pressable
            onPress={() => onOpenDemand?.(demand.id)}
            disabled={!canOpenDemand || !demand.id}
            accessibilityRole="button"
            accessibilityLabel="Open linked demand"
            style={({ pressed }) => [
              styles.demandButton,
              (!canOpenDemand || !demand.id) && styles.demandButtonDisabled,
              pressed && canOpenDemand && styles.pressed,
            ]}
          >
            <Text style={styles.demandButtonText}>{demand.action_label || 'View demand'}</Text>
            <Feather name="arrow-up-right" size={15} color={colors.white} />
          </Pressable>
        </View> : (
          <View style={styles.showcaseTag}>
            <Text style={styles.showcaseText}>
              Seller showcase · visible to buyers for {sellerReelDurationHours ?? 'the configured period'} hours
            </Text>
          </View>
        )}
      </View>

      <Modal
        visible={commentsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboard}
          >
            <View style={styles.commentsSheet}>
              <View style={styles.commentsHeader}>
                <View>
                  <Text style={styles.commentsTitle}>Comments</Text>
                  <Text style={styles.commentsCount}>{commentCount} comments</Text>
                </View>
                <Pressable
                  onPress={() => setCommentsOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close comments"
                  style={styles.closeComments}
                >
                  <Feather name="x" size={19} color={colors.gray[700]} />
                </Pressable>
              </View>
              <ScrollView
                style={styles.commentsList}
                contentContainerStyle={styles.commentsListContent}
                keyboardShouldPersistTaps="handled"
              >
                {commentsLoading ? (
                  <ActivityIndicator color={colors.primary} />
                ) : comments.length === 0 ? (
                  <Text style={styles.commentsEmpty}>No comments yet. Start the conversation.</Text>
                ) : comments.map((comment) => (
                  <View key={comment.id} style={styles.comment}>
                    <Text style={styles.commentName}>{comment.user_name}</Text>
                    <Text style={styles.commentContent}>{comment.content}</Text>
                  </View>
                ))}
              </ScrollView>
              {!isMine && !reel.creator_is_seller && !commentAccess?.has_access ? (
                <View style={styles.commentPaywall}>
                  {effectiveCommentAccessFee != null && effectiveCommentAccessHours != null ? (
                    <Text style={styles.paywallText}>
                      Pay ₦{Number(effectiveCommentAccessFee).toLocaleString()} once to comment
                      on buyer Reels for {effectiveCommentAccessHours} hours.
                    </Text>
                  ) : (
                    <Text style={styles.paywallText}>
                      Current comment-access pricing is unavailable. Refresh Reels and try again.
                    </Text>
                  )}
                  <Pressable
                    onPress={unlockComments}
                    disabled={
                      commentAccessLoading
                      || commentsLoading
                      || effectiveCommentAccessFee == null
                    }
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.unlockButton,
                      (commentAccessLoading || commentsLoading) && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    {commentAccessLoading
                      ? <ActivityIndicator size="small" color={colors.white} />
                      : <Text style={styles.unlockText}>
                        {effectiveCommentAccessFee == null
                          ? 'Fee unavailable'
                          : `Unlock comments · ₦${Number(effectiveCommentAccessFee).toLocaleString()}`}
                      </Text>}
                  </Pressable>
                </View>
              ) : (
                <View style={styles.commentForm}>
                  <TextInput
                    value={commentText}
                    onChangeText={setCommentText}
                    maxLength={1000}
                    multiline
                    placeholder="Add a comment…"
                    placeholderTextColor={colors.gray[400]}
                    style={styles.commentInput}
                    accessibilityLabel="Write a comment"
                  />
                  <Pressable
                    onPress={submitComment}
                    disabled={!commentText.trim() || commentSubmitting}
                    accessibilityRole="button"
                    accessibilityLabel="Post comment"
                    style={({ pressed }) => [
                      styles.postCommentButton,
                      (!commentText.trim() || commentSubmitting) && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    {commentSubmitting
                      ? <ActivityIndicator size="small" color={colors.white} />
                      : <Feather name="send" size={17} color={colors.white} />}
                  </Pressable>
                </View>
              )}
              {commentError ? (
                <Text style={styles.commentError} accessibilityRole="alert">{commentError}</Text>
              ) : null}
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  slide: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: radii.lg,
    backgroundColor: colors.secondary,
  },
  fullScreenSlide: {
    borderRadius: 0,
    backgroundColor: '#000',
  },
  fullScreenHeart: {
    position: 'absolute',
    top: '42%',
    left: '50%',
    marginLeft: -43,
    marginTop: -43,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fullScreenClose: {
    position: 'absolute',
    right: spacing[2],
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,.45)',
  },
  fullScreenMute: {
    position: 'absolute',
    right: spacing[2] + 50,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,.45)',
  },
  videoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gray[800],
  },
  creator: {
    position: 'absolute',
    top: spacing[2],
    left: spacing[2],
    right: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fullScreenCreator: {
    right: 112,
  },
  muteButton: {
    position: 'absolute',
    top: spacing[2],
    right: spacing[2],
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,.42)',
  },
  creatorCopy: {
    flex: 1,
  },
  creatorName: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.bold,
    color: colors.white,
  },
  creatorMeta: {
    marginTop: 2,
    fontFamily,
    fontSize: 11,
    color: 'rgba(255,255,255,.82)',
  },
  bottom: {
    position: 'absolute',
    left: spacing[2],
    right: spacing[2],
    bottom: spacing[2],
    gap: 8,
  },
  bottomWithActionRail: {
    right: spacing[2] + 60,
  },
  actionRail: {
    position: 'absolute',
    right: spacing[1],
    bottom: 178,
    zIndex: 2,
    alignItems: 'center',
    gap: 8,
  },
  fullScreenActionRail: {
    right: spacing[2],
    zIndex: 4,
  },
  actionButton: {
    width: 52,
    alignItems: 'center',
    gap: 1,
  },
  actionIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,.25)',
    backgroundColor: 'rgba(15,23,42,.66)',
  },
  actionIconActive: {
    borderColor: colors.white,
    backgroundColor: colors.primary,
  },
  actionButtonActive: {
    opacity: 1,
  },
  actionLabel: {
    fontFamily,
    fontSize: 9,
    fontWeight: weights.bold,
    color: colors.white,
    textShadowColor: 'rgba(0,0,0,.8)',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 1 },
  },
  actionCount: {
    fontFamily,
    fontSize: 9,
    color: colors.white,
    textShadowColor: 'rgba(0,0,0,.8)',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 1 },
  },
  actionError: {
    fontFamily,
    fontSize: 11,
    color: colors.white,
  },
  caption: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.white,
  },
  demandCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radii.md,
    backgroundColor: 'rgba(14,21,36,.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,.16)',
  },
  demandCopy: {
    flex: 1,
    minWidth: 0,
  },
  demandLabel: {
    fontFamily,
    fontSize: 9,
    fontWeight: weights.bold,
    letterSpacing: 0.8,
    color: 'rgba(255,255,255,.7)',
  },
  demandTitle: {
    marginTop: 3,
    fontFamily,
    fontSize: 13,
    fontWeight: weights.bold,
    color: colors.white,
  },
  demandMeta: {
    marginTop: 3,
    fontFamily,
    fontSize: 10.5,
    color: 'rgba(255,255,255,.76)',
  },
  demandButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  demandButtonDisabled: {
    opacity: 0.5,
  },
  demandButtonText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    color: colors.white,
  },
  showcaseTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,.22)',
    backgroundColor: 'rgba(15,23,42,.72)',
  },
  showcaseText: {
    fontFamily,
    fontSize: 10,
    fontWeight: weights.bold,
    color: colors.white,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15,23,42,.52)',
  },
  modalKeyboard: {
    justifyContent: 'flex-end',
  },
  commentsSheet: {
    maxHeight: '82%',
    minHeight: 320,
    overflow: 'hidden',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: colors.white,
  },
  commentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  commentsTitle: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  commentsCount: {
    marginTop: 2,
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
  },
  closeComments: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: colors.gray[100],
  },
  commentsList: {
    flexGrow: 0,
    maxHeight: 320,
  },
  commentsListContent: {
    gap: 10,
    padding: spacing[2],
  },
  commentsEmpty: {
    paddingVertical: spacing[2],
    fontFamily,
    fontSize: 12,
    color: colors.gray[600],
    textAlign: 'center',
  },
  comment: {
    padding: 11,
    borderRadius: radii.md,
    backgroundColor: colors.gray[50],
  },
  commentName: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  commentContent: {
    marginTop: 3,
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.gray[700],
  },
  commentPaywall: {
    gap: 10,
    padding: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.primaryLight,
  },
  paywallText: {
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.gray[700],
  },
  unlockButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  unlockText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.bold,
    color: colors.white,
  },
  commentForm: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  commentInput: {
    flex: 1,
    maxHeight: 100,
    minHeight: 42,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    fontFamily,
    fontSize: 12,
    color: colors.secondary,
  },
  postCommentButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: colors.primary,
  },
  commentError: {
    paddingHorizontal: spacing[2],
    paddingBottom: spacing[2],
    fontFamily,
    fontSize: 11,
    color: colors.danger,
  },
  disabled: {
    opacity: 0.55,
  },
  pausedIcon: {
    position: 'absolute',
    alignSelf: 'center',
    top: '45%',
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,.42)',
  },
  playbackError: {
    position: 'absolute',
    left: spacing[2],
    right: spacing[2],
    top: '55%',
    alignItems: 'center',
  },
  playbackErrorText: {
    paddingHorizontal: spacing[1],
    paddingVertical: 6,
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,.65)',
    color: colors.white,
    fontFamily,
    fontSize: 12,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
})
