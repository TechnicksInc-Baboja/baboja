// File picker wrappers shared by the upload screens (avatar, buyer-request
// images, offer attachments, chat attachments and dispute evidence).
//
// Each helper resolves to the picked asset — `{ uri, fileName, mimeType,
// fileSize }` on native, a `File`-backed asset on web — or `null` when the user
// cancels. A missing permission throws an Error whose message is safe to show.

import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'

const IMAGE_ASSET_OPTIONS = {
  mediaTypes: ['images'],
}

/**
 * Pick one image from the camera (`source: 'camera'`) or the photo library.
 *
 * `quality` is the JPEG compression hint (0–1); `allowsEditing` opens the
 * platform crop UI, which is used for square avatars.
 */
export async function pickImage({
  source = 'library',
  quality = 0.8,
  allowsEditing = false,
  aspect,
} = {}) {
  const options = {
    ...IMAGE_ASSET_OPTIONS,
    quality,
    ...(allowsEditing ? { allowsEditing: true } : {}),
    ...(aspect ? { aspect } : {}),
  }

  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (!permission.granted) {
      throw new Error('Camera access is needed to take a photo.')
    }
    const result = await ImagePicker.launchCameraAsync(options)
    return result.canceled ? null : result.assets?.[0] ?? null
  }

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) {
    throw new Error('Photo library access is needed to choose a photo.')
  }
  const result = await ImagePicker.launchImageLibraryAsync(options)
  return result.canceled ? null : result.assets?.[0] ?? null
}

/** Pick one video from the media library or record one with the camera. */
export async function pickVideo({ maxDurationSeconds, source = 'library' } = {}) {
  const options = {
    mediaTypes: ['videos'],
    ...(maxDurationSeconds ? { videoMaxDuration: maxDurationSeconds } : {}),
  }

  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (!permission.granted) {
      throw new Error('Camera access is needed to record a video.')
    }
    const result = await ImagePicker.launchCameraAsync(options)
    return result.canceled ? null : result.assets?.[0] ?? null
  }

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) {
    throw new Error('Photo and video library access is needed to choose a video.')
  }
  const result = await ImagePicker.launchImageLibraryAsync(options)
  return result.canceled ? null : result.assets?.[0] ?? null
}

/** Pick one document. `type` is a MIME filter or list of MIME filters. */
export async function pickDocument({ type = '*/*', multiple = false } = {}) {
  const result = await DocumentPicker.getDocumentAsync({
    type,
    copyToCacheDirectory: true,
    multiple,
  })
  if (result.canceled) return null
  const asset = result.assets?.[0] ?? null
  if (!asset || asset.file || !result.output?.[0]) return asset
  return { ...asset, file: result.output[0] }
}

/** Pick an image, falling back to the document picker for image files. */
export async function pickImageOrDocument({ type = ['image/*'] } = {}) {
  return pickDocument({ type })
}
