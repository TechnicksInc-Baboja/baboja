// DEMO chat presence metadata (AGENTS §9).
//
// The website chat app reads `buyer_is_online`, `seller_is_online`,
// `*_last_seen_at` and `*_typing` from the Django API. The mobile phase has no
// backend, so these values are seeded locally and recomputed on every read.
// Nothing here is a real presence signal — the Chat screens label the demo
// behaviour and the values reset when the app reloads.

export const DEMO_CHAT_NOTICE =
  'Chat is a local demo. Presence, typing indicators and read receipts are simulated on this device only.'

// `lastSeenMinutesAgo` is converted to a real timestamp when read so the
// "Last seen …" label stays believable instead of showing a fixed old date.
export const DEMO_CHAT_PRESENCE = {
  101: { online: true },
  103: { online: false, lastSeenMinutesAgo: 125 },
  109: { online: true },
  201: { online: true },
  302: { online: true },
  314: { online: false, lastSeenMinutesAgo: 26 * 60 },
  316: { online: false, lastSeenMinutesAgo: 12 },
}

// The first time the demo buyer opens this conversation the seller is shown
// typing for a few seconds, so the typing indicator is visible without
// inventing a fake incoming reply.
export const DEMO_CHAT_TYPING_CONVERSATION = 'demo-conv-1'
export const DEMO_CHAT_TYPING_WINDOW_MS = 6000

export const DEMO_CHAT_REJECTION_BLOCK_MS = 24 * 60 * 60 * 1000
