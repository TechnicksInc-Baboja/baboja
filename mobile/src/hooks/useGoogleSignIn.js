import { ResponseType } from 'expo-auth-session'
import * as Google from 'expo-auth-session/providers/google'
import Constants, { AppOwnership } from 'expo-constants'
import * as WebBrowser from 'expo-web-browser'
import { useCallback, useMemo } from 'react'
import { Platform } from 'react-native'

import {
  GOOGLE_ANDROID_CLIENT_ID,
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_REDIRECT_URI,
  GOOGLE_SCOPES,
  GOOGLE_WEB_CLIENT_ID,
  platformGoogleClientId,
  reversedClientIdRedirectUri,
} from '../services/googleAuth'

// Required by expo-auth-session: without this the browser/popup that Google
// redirects back into is never completed, so `promptAsync` hangs and the
// button stays spinning forever on native.
WebBrowser.maybeCompleteAuthSession()

const IS_NATIVE = Platform.OS !== 'web'

// Expo Go runs inside the Expo Go app, so the redirect comes back to Expo Go's
// own scheme (`host.exp.Exponent`), which no Google client can register.
//
// `appOwnership === 'expo'` is the only reliable Expo Go signal:
//   - `executionEnvironment === 'storeClient'` also matches development builds
//     that use expo-dev-client, so it reports false positives.
//   - `expoGoConfig` is populated from the *embedded* app config (or the
//     dev-launcher manifest) on native, so development builds get a non-null
//     value too — using it wrongly blocked Google sign-in outside Expo Go.
// The field is deprecated, but it is still set by the native module and has no
// non-deprecated replacement that distinguishes Expo Go from a dev build.
const IS_EXPO_GO = Constants.appOwnership === AppOwnership.Expo

/**
 * Explains why native Google sign-in cannot start, or returns null when it can.
 * Checked before opening a browser so the user gets a real message instead of
 * Google's `redirect_uri_mismatch` page and a silent return.
 */
function nativeConfigError() {
  if (!IS_NATIVE) return null
  if (IS_EXPO_GO) {
    // Expo Go is a sandbox: the redirect can only come back to Expo Go's own
    // scheme, so no Google OAuth client can be pointed at it. A development
    // build of this app registers its own scheme and works.
    return 'Google sign-in needs a development build: Expo Go cannot receive the Google redirect. Run npx expo run:android (or npx expo run:ios) with the platform Google client ID set, then sign in from that build — or use email and password here.'
  }
  if (!platformGoogleClientId()) {
    const variable =
      Platform.OS === 'ios'
        ? 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'
        : 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'
    return `Google sign-in is not configured for ${Platform.OS}. Set ${variable} to an OAuth client of that platform type and rebuild the app.`
  }
  return null
}

/**
 * Runs Google sign-in in the system browser (ASWebAuthenticationSession on iOS,
 * Custom Tabs on Android, a popup on web) and resolves with the Google access
 * token that `POST /auth/google/` accepts.
 *
 * Resolves with `null` when the user closes the browser without finishing, so
 * callers can just stop. Real failures throw a user-facing Error.
 *
 * The implicit flow is used because the backend accepts a Google access token
 * directly, so no client secret or code exchange is needed on the device.
 */
export function useGoogleSignIn() {
  const config = useMemo(() => {
    // Web uses the page origin (handled by expo-auth-session). Native needs a
    // scheme the app is allowed to open: the client's reversed client ID.
    const nativeClientId = platformGoogleClientId()
    const redirectUri =
      GOOGLE_REDIRECT_URI ||
      (IS_NATIVE && nativeClientId
        ? reversedClientIdRedirectUri(nativeClientId)
        : undefined)

    return {
      clientId: GOOGLE_WEB_CLIENT_ID,
      iosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
      androidClientId: GOOGLE_ANDROID_CLIENT_ID || undefined,
      redirectUri,
      responseType: ResponseType.Token,
      scopes: GOOGLE_SCOPES,
    }
  }, [])

  const [request, , promptAsync] = Google.useAuthRequest(config)

  const signIn = useCallback(async () => {
    const configError = nativeConfigError()
    if (configError) throw new Error(configError)

    if (!request) {
      // The request is built in an effect on mount; this only happens if the
      // button is tapped in the first frame after the screen appears.
      throw new Error('Google sign-in is still loading. Please try again in a moment.')
    }

    const result = await promptAsync()

    if (result.type === 'error') {
      throw new Error(result.error?.message || 'Google sign-in failed. Please try again.')
    }
    if (result.type !== 'success') return null

    const token = result.params?.access_token || result.params.id_token
    if (!token) throw new Error('Google did not return a token. Please try again.')
    return token
  }, [promptAsync, request])

  return { signIn, ready: Boolean(request) }
}
