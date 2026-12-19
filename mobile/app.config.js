// Dynamic Expo config. `app.json` is still the source of truth; this file only
// derives the extra URL schemes that native Google sign-in needs.
//
// Google's iOS/Android OAuth clients redirect to their *reversed* client ID:
//
//   com.googleusercontent.apps.123-abc.apps.googleusercontent.com
//     -> com.googleusercontent.apps.123-abc
//
// That scheme has to be declared in the app config, otherwise the OS does not
// hand the OAuth redirect back to the app and the browser stays open. Deriving
// it here means setting the client ID in `.env.local` is enough: no manual
// `app.json` edit, and the scheme can never drift out of sync with the client.
//
// These schemes only matter for native builds. Expo Go cannot receive them, so
// Google sign-in is rejected there (see src/hooks/useGoogleSignIn.js).

const staticConfig = require('./app.json')

const GOOGLE_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com'

/** `com.googleusercontent.apps.<id>` for a Google client ID, else null. */
function reversedClientIdScheme(clientId, variable) {
  const id = String(clientId ?? '').trim()
  if (!id) return null
  if (!id.endsWith(GOOGLE_CLIENT_ID_SUFFIX)) {
    console.warn(
      `[app.config.js] ${variable} is not a Google OAuth client ID; its redirect scheme was not registered.`
    )
    return null
  }
  return `com.googleusercontent.apps.${id.slice(0, -GOOGLE_CLIENT_ID_SUFFIX.length)}`
}

module.exports = ({ config } = {}) => {
  // Expo passes app.json's contents when both files exist.
  const base = config ?? staticConfig.expo

  const baseSchemes = Array.isArray(base.scheme)
    ? base.scheme
    : base.scheme
      ? [base.scheme]
      : []

  const googleSchemes = [
    reversedClientIdScheme(
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'
    ),
    reversedClientIdScheme(
      process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
      'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'
    ),
  ].filter(Boolean)

  if (googleSchemes.length === 0) return base

  return {
    ...base,
    // De-duplicated: the same client ID could be set for both platforms.
    scheme: [...new Set([...baseSchemes, ...googleSchemes])],
  }
}
