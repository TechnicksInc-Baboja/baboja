import { useState } from 'react'
import { MessageSquare, RefreshCw, Search, X } from 'lucide-react'

import ChatContactAccessBanner from '../ChatContactAccess'
import {
  formatLastSeen,
  formatRelativeTime,
  getOtherParty,
  messagePreview,
} from './chatDockUtils'

/**
 * Conversation list for the popup Chat dock.
 *
 * Rows mirror the full Chat app: avatar with presence dot, online/offline text,
 * last message, relative time, unread badge, request title and status pill.
 */
export default function ChatDockList({
  conversations,
  loading,
  error,
  search,
  onSearchChange,
  onSelect,
  currentUserEmail,
  onRetry,
  accessExpired = false,
  accessError = false,
  onRenewAccess,
}) {
  const [avatarErrors, setAvatarErrors] = useState({})

  return (
    <div className="chat-dock-list-wrap">
      <label className="chat-dock-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search chats"
          aria-label="Search conversations"
        />
        {search ? (
          <button
            type="button"
            className="chat-dock-search-clear"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
          >
            <X size={12} />
          </button>
        ) : null}
      </label>

      {accessExpired ? (
        <ChatContactAccessBanner
          onRenew={onRenewAccess}
          prefix="chat-dock"
          compact
        />
      ) : null}

      <div className="chat-dock-list">
        {loading ? (
          <div className="chat-dock-state">
            <span className="chat-dock-spinner" />
            <span>Loading conversations…</span>
          </div>
        ) : error ? (
          <div className="chat-dock-state chat-dock-state--error">
            <p>{error}</p>
            <span className="chat-dock-state-actions">
              {accessError ? (
                <button
                  type="button"
                  className="chat-dock-btn chat-dock-btn--primary"
                  onClick={onRenewAccess}
                >
                  Renew access
                </button>
              ) : null}
              <button
                type="button"
                className={`chat-dock-btn${accessError ? '' : ' chat-dock-btn--primary'}`}
                onClick={onRetry}
              >
                <RefreshCw size={13} /> Retry
              </button>
            </span>
          </div>
        ) : conversations.length === 0 ? (
          <div className="chat-dock-state">
            <MessageSquare size={30} />
            <h4>{search ? 'No matches' : 'No conversations yet'}</h4>
            <p>
              {search
                ? 'Try a different name, request or message.'
                : 'Chats appear here after a seller contacts a buyer about a request.'}
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const other = getOtherParty(conv, currentUserEmail)
            const avatarKey = `row-${conv.id}`
            const showAvatar = other.avatar && !avatarErrors[avatarKey]
            const unread = (conv.unread_count || 0) > 0

            return (
              <button
                key={conv.id}
                type="button"
                className={`chat-dock-row${unread ? ' chat-dock-row--unread' : ''}`}
                onClick={() => onSelect(conv)}
              >
                <span className="chat-dock-avatar-wrap">
                  <span
                    className="chat-dock-avatar"
                    style={{ background: showAvatar ? 'transparent' : other.color }}
                  >
                    {showAvatar ? (
                      <img
                        src={other.avatar}
                        alt=""
                        onError={() => setAvatarErrors((prev) => ({ ...prev, [avatarKey]: true }))}
                      />
                    ) : (
                      other.name.charAt(0).toUpperCase()
                    )}
                  </span>
                  <span
                    className={`chat-dock-dot${other.online ? ' chat-dock-dot--online' : ' chat-dock-dot--offline'}`}
                    aria-hidden="true"
                  />
                </span>

                <span className="chat-dock-row-main">
                  <span className="chat-dock-row-top">
                    <span className="chat-dock-row-name">{other.name}</span>
                    <span className="chat-dock-row-time">
                      {conv.last_message ? formatRelativeTime(conv.last_message.created_at) : ''}
                    </span>
                  </span>

                  <span className="chat-dock-row-bottom">
                    <span className="chat-dock-row-preview">
                      {other.typing
                        ? <em className="chat-dock-typing-inline">typing…</em>
                        : messagePreview(conv.last_message)}
                    </span>
                    {unread ? (
                      <span className="chat-dock-row-badge">
                        {conv.unread_count > 99 ? '99+' : conv.unread_count}
                      </span>
                    ) : null}
                  </span>

                  <span className="chat-dock-row-meta">
                    <span className={`chat-dock-presence${other.online ? ' chat-dock-presence--online' : ''}`}>
                      {other.online ? 'Online' : formatLastSeen(other.lastSeenAt)}
                    </span>
                    {conv.buyer_request_title ? (
                      <span className="chat-dock-row-request">{conv.buyer_request_title}</span>
                    ) : null}
                    {conv.status === 'pending' ? (
                      <span className="chat-dock-pill chat-dock-pill--pending">Pending</span>
                    ) : null}
                    {conv.status === 'rejected' ? (
                      <span className="chat-dock-pill chat-dock-pill--rejected">Rejected</span>
                    ) : null}
                  </span>
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
