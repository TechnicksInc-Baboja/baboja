// Messaging limits mirrored from `backend/messaging/serializers.py`
// (`MessageCreateSerializer`). The backend stays authoritative; these values
// let the composer explain a limit before a 400 round trip.

/** Max attachment size accepted for a message (2 MB). */
export const MAX_MESSAGE_ATTACHMENT_BYTES = 2 * 1024 * 1024

/** Longest message body accepted by the API, in characters. */
export const MAX_MESSAGE_LENGTH = 1000

// The API accepts `image/*`, `video/*` and `audio/*` attachments only.
export const MESSAGE_ATTACHMENT_MIME_TYPES = ['image/*', 'video/*', 'audio/*']
