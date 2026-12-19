import { Feather } from '@expo/vector-icons'
import * as Linking from 'expo-linking'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

export default function AttachmentPreview({
  attachment,
  onPress,
  removable = false,
  onRemove,
  pending = false,
}) {
  if (!attachment) return null
  const { url, name, type } = attachment
  const isImage = type === 'image'

  if (isImage) {
    const content = (
      <Image source={{ uri: url }} style={styles.image} resizeMode="cover" />
    )
    if (pending) {
      return (
        <View style={styles.pendingImageWrap}>
          {content}
          {removable && (
            <Pressable
              onPress={onRemove}
              style={styles.pendingImageRemove}
              accessibilityRole="button"
              accessibilityLabel="Remove attachment"
              hitSlop={6}
            >
              <Feather name="x" size={12} color={colors.white} />
            </Pressable>
          )}
        </View>
      )
    }
    if (onPress) {
      return (
        <Pressable
          style={styles.wrapper}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Open attachment ${name || 'image'}`}
        >
          {content}
        </Pressable>
      )
    }
    return <View style={styles.wrapper}>{content}</View>
  }

  const iconName = type === 'video' ? 'video' : type === 'audio' ? 'headphones' : 'file-text'

  const handlePress = () => {
    if (onPress) return onPress()
    if (url) Linking.openURL(url).catch(() => {})
  }

  if (pending) {
    return (
      <View style={styles.pendingRow}>
        <View style={styles.pendingIconWrap}>
          <Feather name={iconName} size={14} color={colors.primary} />
        </View>
        <Text style={styles.pendingName} numberOfLines={1}>
          {name || 'Attachment'}
        </Text>
        {removable && (
          <Pressable
            onPress={onRemove}
            style={styles.removeBtn}
            accessibilityRole="button"
            accessibilityLabel="Remove attachment"
          >
            <Feather name="x" size={14} color={colors.gray[500]} />
          </Pressable>
        )}
      </View>
    )
  }

  return (
    <Pressable
      style={styles.fileWrap}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`Open attachment ${name || 'file'}`}
    >
      <View style={styles.fileIcon}>
        <Feather name={iconName} size={16} color={colors.primary} />
      </View>
      <Text style={styles.fileName} numberOfLines={2}>
        {name || 'Attachment'}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: 'flex-start',
    marginBottom: spacing[1],
  },
  image: {
    width: 160,
    height: 120,
    borderRadius: radii.lg,
    backgroundColor: colors.gray[100],
  },
  fileWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    padding: spacing[1],
    paddingRight: spacing[2],
    borderRadius: radii.lg,
    backgroundColor: colors.primaryLight,
    maxWidth: '90%',
    marginBottom: spacing[1],
  },
  fileIcon: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.secondary,
    flexShrink: 1,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingVertical: 4,
    paddingHorizontal: spacing[1],
    borderRadius: radii.full,
    backgroundColor: colors.gray[100],
    alignSelf: 'flex-start',
  },
  pendingIconWrap: {
    width: 20,
    height: 20,
    borderRadius: radii.full,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingName: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
    maxWidth: 140,
  },
  removeBtn: {
    padding: 2,
    borderRadius: radii.full,
  },
  pendingImageWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
  },
  pendingImageRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15,23,42,0.72)',
  },
})
