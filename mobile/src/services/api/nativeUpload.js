// Native multipart uploads through `expo-file-system`.
//
// React Native's `fetch` serialises `FormData` through its XHR bridge, and on
// recent React Native versions that bridge rejects picked `file://` assets on
// Android ("Network request failed") before the request leaves the device.
// This is why a JSON create succeeds while the photo upload fails on a phone
// even though the same code works in Expo web.
//
// expo-file-system ships its own native uploader (OkHttp on Android,
// NSURLSession on iOS): it streams the file from disk and writes the part
// filename, MIME type, field name and extra text fields itself, so uploads no
// longer depend on the JS FormData bridge. Web keeps using a real `File` and
// `fetch` (see `uploads.js` / `client.js`).

import { File, UploadType } from 'expo-file-system'
import { Platform } from 'react-native'

import { pickedMimeType } from './uploads'

/**
 * True when the picked asset can be streamed by the native uploader.
 *
 * Only `file://` URIs are supported: `expo-image-picker` and
 * `expo-document-picker` (with `copyToCacheDirectory`) return cache files, but
 * a raw `content://` URI must still go through FormData.
 */
export function canUploadNatively(file) {
  return Platform.OS !== 'web' && /^file:\/\//i.test(String(file?.uri ?? ''))
}

/** Drop empty values and coerce the rest to strings, as form fields must be. */
function formParameters(parameters) {
  const result = {}
  Object.entries(parameters ?? {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    result[key] = String(value)
  })
  return result
}

/**
 * POST one picked file as `multipart/form-data`.
 *
 * Resolves with `{ status, text }` for any completed HTTP response, including
 * 4xx/5xx, and rejects only when the request itself cannot be made.
 */
export async function uploadNatively({
  url,
  field,
  file,
  parameters,
  headers,
  signal,
}) {
  const response = await new File(file.uri).upload(url, {
    httpMethod: 'POST',
    uploadType: UploadType.MULTIPART,
    fieldName: field,
    mimeType: pickedMimeType(file),
    parameters: formParameters(parameters),
    headers,
    // Foreground keeps the response available to the awaiting caller; the
    // background session is unnecessary for a user-initiated upload.
    sessionType: 'foreground',
    signal,
  })

  return { status: response.status, text: response.body ?? '' }
}
