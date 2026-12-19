import { Feather } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import ScreenContainer from '../components/layout/ScreenContainer'
import { colors, radii, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography

export default function NotFoundScreen() {
  const router = useRouter()

  return (
    <ScreenContainer>
      <View style={styles.wrap}>
        <Feather name="alert-circle" size={40} color={colors.gray[400]} />
        <Text style={styles.title}>Page not found</Text>
        <Text style={styles.description}>
          The screen you are looking for does not exist.
        </Text>
        <Pressable
          style={styles.button}
          onPress={() => router.replace('/dashboard')}
          accessibilityRole="button"
          accessibilityLabel="Go to Dashboard"
        >
          <Text style={styles.buttonText}>Go to Dashboard</Text>
        </Pressable>
      </View>
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  description: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[600],
    textAlign: 'center',
  },
  button: {
    marginTop: spacing[2],
    paddingHorizontal: spacing[3],
    height: 44,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.white,
  },
})
