import { Feather } from '@expo/vector-icons'
import { useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'

import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography

// Normalise `request.images` (objects `{ id, image }` or plain url strings)
// into a list of usable image urls, dropping empty entries.
function toUrls(images) {
  if (!Array.isArray(images)) return []
  return images
    .map((img) => (typeof img === 'string' ? img : img?.image))
    .filter((url) => typeof url === 'string' && url.length > 0)
}

function chunk(items, size) {
  const rows = []
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size))
  return rows
}

/**
 * DemandImages — the website's `.df-images` block on a demand card
 * (`DemandCardImages`): one image at 16:9, two side by side at 4:3, or a 2x2
 * grid at 1:1 with a "+N" overlay. Falls back to the `.df-placeholder` when
 * the request has no images or every image fails to load.
 */
export default function DemandImages({ images }) {
  const urls = toUrls(images)
  const [failed, setFailed] = useState(() => [])

  const markFailed = (url) =>
    setFailed((prev) => (prev.includes(url) ? prev : [...prev, url]))

  const available = urls.filter((url) => !failed.includes(url))

  if (available.length === 0) {
    return (
      <View style={styles.wrap}>
        <LinearGradient
          colors={[colors.gray[100], colors.gray[200]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.placeholder}
        >
          <Feather name="image" size={26} color={colors.gray[400]} />
          <Text style={styles.placeholderText}>No Image Available</Text>
        </LinearGradient>
      </View>
    )
  }

  if (available.length === 1) {
    return (
      <View style={styles.wrap}>
        <View style={styles.single}>
          <Image
            source={{ uri: available[0] }}
            style={styles.fill}
            resizeMode="cover"
            accessibilityLabel="Request image"
            onError={() => markFailed(available[0])}
          />
        </View>
      </View>
    )
  }

  if (available.length === 2) {
    return (
      <View style={styles.wrap}>
        <View style={styles.duo}>
          {available.map((url, i) => (
            <View key={`${url}-${i}`} style={styles.duoItem}>
              <Image
                source={{ uri: url }}
                style={styles.fill}
                resizeMode="cover"
                accessibilityLabel={`Request image ${i + 1}`}
                onError={() => markFailed(url)}
              />
            </View>
          ))}
        </View>
      </View>
    )
  }

  const visible = available.slice(0, 4)
  const remaining = available.length - visible.length

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {chunk(visible, 2).map((row, rowIndex) => (
          <View key={rowIndex} style={styles.gridRow}>
            {row.map((url, colIndex) => {
              const index = rowIndex * 2 + colIndex
              const isLast = index === 3 && remaining > 0
              return (
                <View key={`${url}-${index}`} style={styles.gridItem}>
                  <Image
                    source={{ uri: url }}
                    style={styles.fill}
                    resizeMode="cover"
                    accessibilityLabel={`Request image ${index + 1}`}
                    onError={() => markFailed(url)}
                  />
                  {isLast ? (
                    <View style={styles.overlay}>
                      <Text style={styles.overlayText}>{`+${remaining}`}</Text>
                    </View>
                  ) : null}
                </View>
              )
            })}
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: spacing[1],
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  single: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.gray[100],
  },
  duo: {
    flexDirection: 'row',
    gap: 6,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  duoItem: {
    flex: 1,
    aspectRatio: 4 / 3,
    backgroundColor: colors.gray[100],
  },
  grid: {
    gap: 4,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  gridRow: {
    flexDirection: 'row',
    gap: 4,
  },
  gridItem: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: colors.gray[100],
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  overlayText: {
    fontFamily,
    fontSize: 18,
    fontWeight: weights.bold,
    color: colors.white,
  },
  placeholder: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  placeholderText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.medium,
    color: colors.gray[400],
  },
})
