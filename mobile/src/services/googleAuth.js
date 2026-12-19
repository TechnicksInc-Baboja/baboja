// Google OAuth configuration for the mobile app.
//
// Sign-in reuses the website's Google OAuth client (see
// frontend/src/main.jsx) and hands the resulting Google access token to
// POST /auth/google/, which returns the same JWT pair as /auth/login/
// (see backend/api_docs.md).
//
// Client IDs are public identifiers that already ship in the web bundle; no
// client secret is used because the implicit flow never needs one.
//
// Overrides (all optional, read from `.env.local`):
//   EXPO_PUBLIC_GOOGLE_CLIENT_ID          web client, defaults to the website client
//   EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID      iOS OAuth client (development build)
//   EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID  Android OAuth client (development build)
//   EXPO_PUBLIC_GOOGLE_REDIRECT_URI       exact redirect URI registered on that client
//
// Google validates the client *type* and the redirect URI, so the web client
// only works in a browser: native needs an iOS/Android OAuth client whose
// reversed-client-ID scheme the app can open. Expo Go cannot receive that
// redirect at all, so native Google sign-in requires a development build.

import { Platform } from 'react-native'

const WEB_CLIENT_ID =
  '642768036963-lir8nq4nglqcaofmuul1m6ochd3agrqe.apps.googleusercontent.com'

// Expo only inlines `process.env.EXPO_PUBLIC_*` when it is written out
// literally, so these cannot be read through a helper.
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || WEB_CLIENT_ID

export const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || ''

export const GOOGLE_ANDROID_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || ''

export const GOOGLE_REDIRECT_URI = process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI || ''

export const GOOGLE_SCOPES = ['openid', 'profile', 'email']

/** The OAuth client that matches the current platform ('' when unconfigured). */
export function platformGoogleClientId() {
  if (Platform.OS === 'ios') return GOOGLE_IOS_CLIENT_ID
  if (Platform.OS === 'android') return GOOGLE_ANDROID_CLIENT_ID
  return GOOGLE_WEB_CLIENT_ID
}

/**
 * Google installed-app clients (iOS and Android) redirect to their reversed
 * client ID, e.g. `com.googleusercontent.apps.123-abc:/oauthredirect`. That
 * scheme must be registered in the app config (`expo.scheme`) so the OS hands
 * the redirect back to this app; `app.config.js` derives it automatically from
 * the configured native client IDs.
 */
export function reversedClientIdRedirectUri(clientId) {
  const reversed = String(clientId).replace(/\.apps\.googleusercontent\.com$/, '')
  return `com.googleusercontent.apps.${reversed}:/oauthredirect`
}
