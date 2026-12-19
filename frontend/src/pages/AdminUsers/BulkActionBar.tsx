export default function BulkActionBar({
  count,
  onAction,
  disabled,
}: {
  count: number
  onAction: (action: string) => void
  disabled: boolean
}) {
  if (count === 0) return null

  return (
    <div className="ad-um-bulk-bar">
      <span className="ad-um-bulk-bar-label">
        <strong>{count}</strong> user{count !== 1 ? 's' : ''} selected
      </span>
      <button
        className="ad-um-bulk-btn"
        disabled={disabled}
        onClick={() => onAction('verify')}
      >
        Verify Sellers
      </button>
      <button
        className="ad-um-bulk-btn ad-um-bulk-btn--danger"
        disabled={disabled}
        onClick={() => onAction('suspend')}
      >
        Suspend
      </button>
      <button
        className="ad-um-bulk-btn ad-um-bulk-btn--danger"
        disabled={disabled}
        onClick={() => onAction('ban')}
      >
        Ban
      </button>
      <button
        className="ad-um-bulk-btn"
        disabled={disabled}
        onClick={() => onAction('reactivate')}
      >
        Reactivate
      </button>
    </div>
  )
}
