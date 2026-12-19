import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCheck,
  FileText,
  Inbox,
  MessageCircle,
  Send,
  X,
} from 'lucide-react'

import {
  formatRemaining,
  formatTime,
  getRejectionRemaining,
  groupMessages,
  isImageAttachment,
} from './chatDockUtils'
import ChatContactAccessBanner from '../ChatContactAccess'

function Bubble({ message, isSent, locked, demandCard, demandImage, demandTitle }) {
  const [imageFailed, setImageFailed] = useState(false)

  return (
    <div className={`chat-dock-bubble-row${isSent ? ' chat-dock-bubble-row--sent' : ''}`}>
      <div
        className={`chat-dock-bubble${isSent ? ' chat-dock-bubble--sent' : ' chat-dock-bubble--received'}${locked ? ' chat-dock-bubble--locked' : ''}`}
      >
        {demandCard ? (
          <div className="chat-dock-demand-card">
            <span className="chat-dock-demand-card-img">
              {demandImage && !imageFailed
                ? (
                  <img
                    src={demandImage}
                    alt={demandTitle || ''}
                    onError={() => setImageFailed(true)}
                  />
                )
                : <Inbox size={18} />}
            </span>
            <span className="chat-dock-demand-card-copy">
              <span className="chat-dock-demand-card-label">Buyer request</span>
              <span className="chat-dock-demand-card-title">{demandTitle}</span>
            </span>
          </div>
        ) : null}

        {locked ? (
          <span className="chat-dock-locked" aria-label="Message hidden until you accept">
            <span />
            <span />
          </span>
        ) : (
          <>
            {message.attachment && isImageAttachment(message.attachment) ? (
              <a
                className="chat-dock-attachment"
                href={message.attachment}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img src={message.attachment} alt="Attachment" />
              </a>
            ) : message.attachment ? (
              <a
                className="chat-dock-file"
                href={message.attachment}
                target="_blank"
                rel="noopener noreferrer"
              >
                <FileText size={14} /> Download attachment
              </a>
            ) : null}
            {message.content ? <span className="chat-dock-bubble-text">{message.content}</span> : null}
          </>
        )}

        <span className="chat-dock-bubble-meta">
          <span>{formatTime(message.created_at)}</span>
          {isSent ? (
            <span
              className={`chat-dock-tick${message.is_read ? ' chat-dock-tick--read' : ''}`}
              title={message.is_read ? 'Read' : 'Sent'}
            >
              {message.is_read ? <CheckCheck size={12} /> : <Check size={12} />}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  )
}

/**
 * Thread view for the popup Chat dock.
 *
 * Preserves the chat rules: a pending buyer cannot read or reply until they
 * accept, a pending seller may send only the opening message, and three
 * rejections produce the 24h block.
 */
export default function ChatDockThread({
  conversation,
  other,
  messages,
  loading,
  currentUserEmail,
  draft,
  onDraftChange,
  onSend,
  sending,
  sendError,
  onDismissError,
  onBack,
  onAccept,
  onReject,
  acting,
  accessExpired = false,
  onRenewAccess,
}) {
  const listRef = useRef(null)
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    const node = listRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [messages, loading])

  const isBuyer = conversation.buyer === currentUserEmail
  const isSeller = conversation.seller === currentUserEmail
  const hasSellerSent = messages.some((message) => message.sender === currentUserEmail)
  const rejectionRemaining = getRejectionRemaining(conversation.rejected_at)
  const rejectionCount = conversation.rejection_count || 0
  const remainingAttempts = Math.max(0, 3 - rejectionCount)
  const isRejectedBlocked = isSeller && rejectionCount >= 3 && rejectionRemaining > 0
  const canSendOpening = conversation.status === 'pending' && isSeller && !hasSellerSent
  const canRetryRejected = conversation.status === 'rejected' && isSeller && !isRejectedBlocked
  const canCompose = conversation.status === 'active' || canSendOpening || canRetryRejected
  const isRetrying = canRetryRejected
  const composerBlockedByAccess = isSeller && accessExpired
  const isPendingBuyer = conversation.status === 'pending' && isBuyer
  const grouped = groupMessages(messages)

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onSend()
    }
  }

  const renderFooter = () => {
    if (composerBlockedByAccess) {
      return (
        <ChatContactAccessBanner
          onRenew={onRenewAccess}
          prefix="chat-dock"
          compact
        />
      )
    }
    if (isRejectedBlocked) {
      return (
        <div className="chat-dock-banner chat-dock-banner--warning">
          You have been blocked for 24h after 3 rejections — {formatRemaining(rejectionRemaining)}
        </div>
      )
    }
    if (canCompose) {
      return (
        <div className="chat-dock-composer-wrap">
          {isRetrying && (
            <div className="chat-dock-retry-hint">
              {remainingAttempts > 0
                ? `Request rejected — ${remainingAttempts} of 3 attempts remaining. Send a message to try again.`
                : 'Request rejected — send a message to try again.'}
            </div>
          )}
          <div className="chat-dock-composer">
            <textarea
              className="chat-dock-input"
              rows={1}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a message…"
              maxLength={1000}
              aria-label="Message"
            />
            <button
              type="button"
              className="chat-dock-send"
              onClick={onSend}
              disabled={sending || !draft.trim()}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      )
    }
    if (isPendingBuyer) {
      return (
        <div className="chat-dock-lock">
          <span className="chat-dock-lock-icon"><MessageCircle size={20} /></span>
          <strong>Message request</strong>
          <p>A seller is interested in your request. Accept to read the message and reply.</p>
          <span className="chat-dock-lock-actions">
            <button
              type="button"
              className="chat-dock-btn chat-dock-btn--primary"
              onClick={onAccept}
              disabled={acting}
            >
              Accept
            </button>
            <button
              type="button"
              className="chat-dock-btn"
              onClick={onReject}
              disabled={acting}
            >
              Reject
            </button>
          </span>
        </div>
      )
    }
    if (conversation.status === 'pending' && isSeller && hasSellerSent) {
      return <div className="chat-dock-banner">Request sent — waiting for the buyer to accept.</div>
    }
    if (conversation.status === 'pending') {
      return <div className="chat-dock-banner">Send a message to start the conversation request.</div>
    }
    if (conversation.status === 'rejected' && isBuyer) {
      return <div className="chat-dock-banner">You rejected this request.</div>
    }
    return <div className="chat-dock-banner">Conversation is not active.</div>
  }

  return (
    <div className="chat-dock-thread">
      <header className="chat-dock-thread-head">
        <button
          type="button"
          className="chat-dock-icon-btn"
          onClick={onBack}
          aria-label="Back to conversations"
        >
          <ArrowLeft size={17} />
        </button>

        <span className="chat-dock-avatar-wrap chat-dock-avatar-wrap--sm">
          <span
            className="chat-dock-avatar chat-dock-avatar--sm"
            style={{ background: other.avatar && !avatarFailed ? 'transparent' : other.color }}
          >
            {other.avatar && !avatarFailed ? (
              <img src={other.avatar} alt="" onError={() => setAvatarFailed(true)} />
            ) : (
              other.name.charAt(0).toUpperCase()
            )}
          </span>
          <span
            className={`chat-dock-dot${other.online ? ' chat-dock-dot--online' : ' chat-dock-dot--offline'}`}
            aria-hidden="true"
          />
        </span>

        <span className="chat-dock-thread-info">
          <span className="chat-dock-thread-name">{other.name}</span>
          <span className="chat-dock-thread-sub">
            <span className={`chat-dock-presence${other.online ? ' chat-dock-presence--online' : ''}`}>
              {other.online ? 'Online' : (other.lastSeenAt ? `Last seen ${formatLastSeenShort(other.lastSeenAt)}` : 'Offline')}
            </span>
            {conversation.status === 'pending' ? (
              <span className="chat-dock-pill chat-dock-pill--pending">Pending</span>
            ) : null}
            {conversation.status === 'rejected' ? (
              <span className="chat-dock-pill chat-dock-pill--rejected">Rejected</span>
            ) : null}
            {conversation.status === 'active' ? (
              <span className="chat-dock-pill chat-dock-pill--active">Active</span>
            ) : null}
          </span>
        </span>
      </header>

      {(conversation.status === 'pending' || conversation.status === 'rejected') && conversation.buyer_request_title ? (
        <div className="chat-dock-demand">
          <span className="chat-dock-demand-img">
            {conversation.buyer_request_image ? (
              <img src={conversation.buyer_request_image} alt="" />
            ) : (
              <Inbox size={18} />
            )}
          </span>
          <span className="chat-dock-demand-copy">
            <span className="chat-dock-demand-label">Buyer request</span>
            <span className="chat-dock-demand-title">{conversation.buyer_request_title}</span>
          </span>
        </div>
      ) : null}

      <div className="chat-dock-messages" ref={listRef}>
        {loading && messages.length === 0 ? (
          <div className="chat-dock-state">
            <span className="chat-dock-spinner" />
            <span>Loading messages…</span>
          </div>
        ) : grouped.length === 0 ? (
          <div className="chat-dock-state">
            <MessageCircle size={26} />
            <h4>No messages yet</h4>
            <p>Messages will appear here.</p>
          </div>
        ) : (
          grouped.map((item) => {
            if (item.type === 'divider') {
              return (
                <div key={item.key} className="chat-dock-day">
                  <span>{item.label}</span>
                </div>
              )
            }
            const message = item.message
            const isSent = message.sender === currentUserEmail
            const isFirst = messages[0]?.id === message.id
            const locked = isPendingBuyer && !isSent
            return (
              <Bubble
                key={item.key}
                message={message}
                isSent={isSent}
                locked={locked}
                demandCard={isFirst && !!conversation.buyer_request_title}
                demandImage={conversation.buyer_request_image}
                demandTitle={conversation.buyer_request_title}
              />
            )
          })
        )}

        {other.typing ? (
          <div className="chat-dock-typing">
            <span className="chat-dock-typing-bubble"><span /><span /><span /></span>
            <span>{other.name} is typing…</span>
          </div>
        ) : null}
      </div>

      {sendError ? (
        <div className="chat-dock-error" role="alert">
          <span>{sendError}</span>
          <button type="button" onClick={onDismissError} aria-label="Dismiss error">
            <X size={13} />
          </button>
        </div>
      ) : null}

      {renderFooter()}
    </div>
  )
}

// Short "Last seen" label for the compact dock header.
function formatLastSeenShort(dateStr) {
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return 'recently'
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (diffMins < 1) return 'just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'yesterday'
  return `${diffDays}d ago`
}
