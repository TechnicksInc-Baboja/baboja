// Multipart upload helpers shared by every file endpoint the app uses:
// avatar (`/auth/profile/avatar/`), buyer-request images
// (`/buyer-requests/{id}/images/`), offer attachments
// (`/offers/{id}/attachments/`), dispute evidence and message attachments.
//
// A picked asset has a different shape per platform:
// - web: the real `File` object lives on `asset.file`
// - native: `{ uri, fileName | name, mimeType, fileSize | size }`
//
// `apiClient.upload()` (see `client.js`) is the entry point: on a phone it
// streams `file://` assets through the expo-file-system native uploader
// (`nativeUpload.js`), and on web — or for `content://` URIs — it sends a real
// `File` / `{ uri, name, type }` part through FormData. Screens never build
// FormData themselves; the helpers below normalise the picker output and
// attachment URLs.
//
// This module also normalises attachment/media URLs returned by the API, since
// offer attachments, dispute evidence and message attachments come back as
// paths (e.g. `/media/offers/x.pdf`, `/api/messages/attachments/1/?token=…`)
// that `Image` and `Linking.openURL` need resolved against the API origin.

import { File } from 'expo-file-system'
import { Platform } from 'react-native'

import { API_BASE_URL } from './baseConfig'

const EXTENSION_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/webm': 'weba',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif']

// Reverse lookup for MIME inference from a filename/URI extension.
const MIME_BY_EXTENSION = Object.entries(EXTENSION_BY_MIME).reduce(
  (byExtension, [mime, extension]) => {
    if (!byExtension[extension]) byExtension[extension] = mime
    return byExtension
  },
  // Extensions that share a MIME type with the canonical one above.
  { jpeg: 'image/jpeg' }
)

// `http:`, `https:`, `blob:`, `data:`, `file:` … — anything with a scheme is
// already absolute and must not be rewritten.
const ABSOLUTE_URL_PATTERN = /^[a-z][a-z0-9+.-]*:/i
const MIME_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i

/** Strip query/hash and return the lower-cased extension of a name or URI. */
function extensionFrom(value) {
  const path = String(value || '').split(/[?#]/)[0]
  const name = path.split('/').pop() || ''
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : ''
}

function normaliseMimeType(value) {
  if (typeof value !== 'string') return ''
  const mime = value.split(';')[0].trim().toLowerCase()
  return MIME_TYPE_PATTERN.test(mime) ? mime : ''
}

/** `decodeURIComponent` that leaves malformed escapes untouched. */
function decodeComponent(value) {
  const text = String(value ?? '')
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * MIME type for either picker shape, defaulting to a generic binary type.
 *
 * `expo-image-picker` may report `type: 'image' | 'video'` instead of a MIME
 * type, so a value without a `/` is ignored and the type is inferred from the
 * filename, the URI extension or (on web) the backing `File`.
 */
export function pickedMimeType(file = {}) {
  const declared =
    normaliseMimeType(file.mimeType) ||
    normaliseMimeType(file.type) ||
    normaliseMimeType(file.file?.type)
  if (declared) return declared

  const inferred =
    MIME_BY_EXTENSION[extensionFrom(file.name)] ||
    MIME_BY_EXTENSION[extensionFrom(file.fileName)] ||
    MIME_BY_EXTENSION[extensionFrom(file.uri)]
  if (inferred) return inferred

  return 'application/octet-stream'
}

/** Byte size for either picker shape (`null` when the picker omits it). */
export function pickedFileSize(file = {}) {
  return file.fileSize ?? file.size ?? file.file?.size ?? null
}

/**
 * Size for the upload pre-checks, stat-ing `file://` assets when the picker
 * does not report one (`content://` URIs cannot be stat-ed here).
 */
export async function resolvePickedFileSize(file = {}) {
  const reported = pickedFileSize(file)
  if (reported != null) return reported
  const uri = String(file.uri || '')
  if (!/^file:\/\//i.test(uri)) return null
  try {
    const size = new File(uri).size
    return typeof size === 'number' ? size : null
  } catch {
    return null
  }
}

/** Best-effort filename that always carries a usable extension. */
export function pickedFileName(file = {}, fallbackName = 'upload') {
  const candidate =
    file.name ||
    file.fileName ||
    file.file?.name ||
    decodeComponent(String(file.uri || '').split(/[?#]/)[0].split('/').pop() || '')
  if (candidate && candidate.includes('.')) return candidate

  const mime = pickedMimeType(file)
  const extension =
    EXTENSION_BY_MIME[mime] ||
    (mime.endsWith('/octet-stream') ? 'bin' : mime.split('/').pop())
  return `${fallbackName}.${extension || 'bin'}`
}

/** Append a picked asset to an existing FormData under `field`. */
export function appendPickedFile(form, field, file, fallbackName = 'upload') {
  const name = pickedFileName(file, fallbackName)
  if (Platform.OS === 'web' && file.file) {
    form.append(field, file.file, name)
  } else {
    form.append(field, { uri: file.uri, name, type: pickedMimeType(file) })
  }
  return name
}

/**
 * Resolve an API media/attachment path against the API origin.
 *
 * `Image` on native cannot load `/media/...` and `Linking.openURL` cannot open
 * `/api/messages/attachments/…`; both need an absolute URL. Values that already
 * carry a scheme are returned unchanged.
 */
export function absoluteMediaUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (ABSOLUTE_URL_PATTERN.test(raw)) return raw

  const origin = API_BASE_URL.replace(/\/api\/?$/i, '')
  return `${origin}${raw.startsWith('/') ? '' : '/'}${raw}`
}

/** Filename shown for an attachment URL, with a generic fallback. */
export function attachmentNameFrom(value, fallback = 'Attachment') {
  const segment = String(value ?? '').split(/[?#]/)[0].split('/').pop() || ''
  return decodeComponent(segment) || fallback
}

/**
 * Coarse attachment type (`image` | `video` | `audio` | `file`) from a MIME
 * type or a filename. Used to choose the right preview in the chat bubble.
 *
 * Message attachment URLs are signed API paths (`/api/messages/attachments/12/
 * ?token=…`) and carry no filename or MIME type, so they resolve to `file`.
 */
export function attachmentTypeFrom(value = '') {
  const raw = String(value).toLowerCase()
  if (raw.startsWith('image/')) return 'image'
  if (raw.startsWith('video/')) return 'video'
  if (raw.startsWith('audio/')) return 'audio'

  const extension = raw.split(/[?#]/)[0].split('.').pop()
  if (IMAGE_EXTENSIONS.includes(extension)) return 'image'
  if (['mp4', 'mov', 'webm', 'avi', 'mkv'].includes(extension)) return 'video'
  if (['mp3', 'm4a', 'aac', 'wav', 'ogg', 'weba'].includes(extension)) return 'audio'
  return 'file'
}
