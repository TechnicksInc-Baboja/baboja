import { AlertTriangle, Wallet } from 'lucide-react'

/**
 * Renewal prompt shared by the full Chat app and the popup dock.
 *
 * `prefix` selects the surface's CSS namespace (`chat` or `chat-dock`) so the
 * banner inherits the surrounding styles.
 */
export default function ChatContactAccessBanner({
  onRenew,
  prefix = 'chat',
  compact = false,
  message,
  fee = 500,
  durationDays = 3,
}) {
  const base = `${prefix}-access-banner`
  return (
    <div
      className={`${base}${compact ? ` ${base}--compact` : ''}`}
      role="status"
    >
      <span className={`${base}-icon`} aria-hidden="true">
        <AlertTriangle size={compact ? 14 : 16} />
      </span>
      <span className={`${base}-copy`}>
        <strong>Contact access expired</strong>
        <span>
          {message
            || `Renew the existing ₦${fee} contact fee for ${durationDays} days (72 hours) to continue messaging and calling. You can still read your chats.`}
        </span>
      </span>
      <button
        type="button"
        className={`${base}-btn`}
        onClick={onRenew}
      >
        <Wallet size={compact ? 12 : 14} />
        Renew access
      </button>
    </div>
  )
}
