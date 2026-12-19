import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle, ArrowLeft, Check, CheckCheck, FileText, Headphones, Inbox, MessageCircle,
  MessageSquare, Paperclip, RefreshCw, Search, Send, Video, X,
} from 'lucide-react'

import { chatService } from '../../services'
import { useApp } from '../../context/AppContext'
import ContactFeeModal from '../../components/ContactFeeGate'
import { useContactFeeGate } from '../../components/ContactFeeGate/useContactFeeGate'
import ChatContactAccessBanner from '../../components/ChatContactAccess'
import CallPanel from './CallPanel'
import {
  isContactAccessError,
  useChatContactAccess,
} from '../../components/ChatContactAccess/useChatContactAccess'
import './ChatApp.css'

const PRESENCE_REFRESH_MS = 5_000
const HEARTBEAT_MS = 30_000
const LIST_REFRESH_MS = 20_000
const TYPING_THROTTLE_MS = 2_500

const DAY_MS = 86_400_000
const REJECTION_BLOCK_MS = DAY_MS
const MAX_MESSAGE_LENGTH = 1000

function extractArray(data) {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}

function formatTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function formatRelativeTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (diffMins < 1) return 'Now'
  if (diffMins < 60) return `${diffMins}m`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d`
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  })
}

function formatLastSeen(dateStr) {
  if (!dateStr) return 'Offline'
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return 'Offline'
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (diffMins < 1) return 'Last seen just now'
  if (diffMins < 60) return `Last seen ${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `Last seen ${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Last seen yesterday'
  if (diffDays < 7) return `Last seen ${diffDays}d ago`
  return `Last seen ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

function getDayLabel(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diffDays = Math.round((today - target) / DAY_MS)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  })
}

function nameToColor(name) {
  if (!name) return '#64748B'
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash)
  const colors = ['#2563EB', '#16A34A', '#7C3AED', '#DC2626', '#D97706', '#0891B2', '#DB2777', '#65A30D']
  return colors[Math.abs(hash) % colors.length]
}

function getOtherParty(conv, currentUserEmail) {
  const viewerEmail = String(currentUserEmail || '').trim().toLowerCase()
  const buyerEmail = String(conv?.buyer || '').trim().toLowerCase()
  const sellerEmail = String(conv?.seller || '').trim().toLowerCase()
  const viewerIsBuyer = Boolean(viewerEmail) && viewerEmail === buyerEmail
  const viewerIsSeller = Boolean(viewerEmail) && viewerEmail === sellerEmail

  // While the signed-in user is still loading (or the participant fields are
  // missing) we cannot tell which side is "the other" one. Return a neutral
  // placeholder instead of silently treating the viewer as the seller.
  if (!viewerIsBuyer && !viewerIsSeller) {
    return {
      email: null,
      name: '—',
      avatar: null,
      color: '#64748B',
      online: false,
      lastSeenAt: null,
      typing: false,
    }
  }

  return {
    email: viewerIsBuyer ? conv.seller : conv.buyer,
    name: (viewerIsBuyer ? conv.seller_name : conv.buyer_name) || (viewerIsBuyer ? conv.seller : conv.buyer) || '—',
    avatar: viewerIsBuyer ? conv.seller_avatar : conv.buyer_avatar,
    color: nameToColor(viewerIsBuyer ? conv.seller : conv.buyer),
    online: viewerIsBuyer ? !!conv.seller_is_online : !!conv.buyer_is_online,
    lastSeenAt: viewerIsBuyer ? conv.seller_last_seen_at : conv.buyer_last_seen_at,
    typing: viewerIsBuyer ? !!conv.seller_typing : !!conv.buyer_typing,
  }
}

function conversationPreview(conv) {
  const message = conv?.last_message
  if (String(message?.content || '').trim()) return message.content
  if (message?.attachment) return 'Sent an attachment'
  if (conv?.status === 'pending') return 'Message request'
  return 'No messages yet'
}

function getAttachmentType(url) {
  if (!url) return null
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico'].includes(ext)) return 'image'
  if (['mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'wma'].includes(ext)) return 'audio'
  return 'file'
}

function getRejectionRemaining(rejectedAt) {
  if (!rejectedAt) return 0
  return Math.max(0, REJECTION_BLOCK_MS - (Date.now() - new Date(rejectedAt).getTime()))
}

function formatRemaining(ms) {
  if (ms <= 0) return ''
  const hours = Math.floor(ms / 3_600_000)
  const mins = Math.floor((ms % 3_600_000) / 60_000)
  return hours > 0 ? `${hours}h ${mins}m remaining` : `${mins}m remaining`
}

function PresenceDot({ online, large = false }) {
  return (
    <span
      className={`chat-presence-dot${online ? ' chat-presence-dot--online' : ' chat-presence-dot--offline'}${large ? ' chat-presence-dot--large' : ''}`}
      aria-hidden="true"
    />
  )
}

function PresenceLabel({ online, lastSeenAt }) {
  return (
    <span className={`chat-presence-text${online ? ' chat-presence-text--online' : ''}`}>
      {online ? 'Online' : formatLastSeen(lastSeenAt)}
    </span>
  )
}

function AttachmentRenderer({ url }) {
  const type = getAttachmentType(url)
  if (type === 'image') {
    return (
      <div className="chat-bubble-attachment">
        <img src={url} alt="attachment" onClick={() => window.open(url, '_blank')} />
      </div>
    )
  }
  if (type === 'video') {
    return <div className="chat-bubble-attachment"><video src={url} controls preload="metadata" /></div>
  }
  if (type === 'audio') {
    return <div className="chat-bubble-attachment"><audio src={url} controls preload="metadata" /></div>
  }
  return (
    <div className="chat-bubble-attachment">
      <a href={url} target="_blank" rel="noopener noreferrer" className="chat-bubble-file">
        <FileText size={16} /> <span>Download attachment</span>
      </a>
    </div>
  )
}

function MessageBubble({ msg, isSent, locked, demandCard, demandImage, demandTitle, isLast }) {
  const [imageFailed, setImageFailed] = useState(false)
  return (
    <div className={`chat-bubble-row${isSent ? ' chat-bubble-row--sent' : ''}`}>
      <div className={`chat-bubble${isSent ? ' chat-bubble--sent' : ' chat-bubble--received'}${locked ? ' chat-bubble--locked' : ''}${demandCard ? ' chat-bubble--rich' : ''}`}>
        {demandCard && (
          <div className="chat-bubble-demand">
            <div className="chat-bubble-demand-img">
              {demandImage && !imageFailed
                ? <img src={demandImage} alt={demandTitle || ''} onError={() => setImageFailed(true)} />
                : <Inbox size={20} />}
            </div>
            <div className="chat-bubble-demand-copy">
              <span className="chat-bubble-demand-label">Buyer request</span>
              <span className="chat-bubble-demand-title">{demandTitle}</span>
            </div>
          </div>
        )}
        {locked ? (
          <div className="chat-bubble-locked">
            <span className="chat-bubble-locked-line" />
            <span className="chat-bubble-locked-line chat-bubble-locked-line--short" />
          </div>
        ) : (
          <>
            {msg.attachment && <AttachmentRenderer url={msg.attachment} />}
            {msg.content && <div className="chat-bubble-text">{msg.content}</div>}
          </>
        )}
        <div className="chat-bubble-meta">
          <span>{formatTime(msg.created_at)}</span>
          {isSent && (
            <span className={`chat-tick${msg.is_read ? ' chat-tick--read' : ''}`} title={msg.is_read ? 'Read' : 'Sent'}>
              {msg.is_read ? <CheckCheck size={13} /> : <Check size={13} />}
            </span>
          )}
        </div>
      </div>
      {isLast && !isSent && <span className="chat-bubble-tail" aria-hidden="true" />}
    </div>
  )
}

export default function ChatAppPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useApp()
  const currentUserEmail = user?.email ?? ''

  const [conversations, setConversations] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [selectedConv, setSelectedConv] = useState(null)
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [sendingConvId, setSendingConvId] = useState(null)
  const [sendError, setSendError] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [filePreviewUrl, setFilePreviewUrl] = useState(null)
  const [avatarErrors, setAvatarErrors] = useState({})
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 820)
  const [accessError, setAccessError] = useState(false)
  // Deep-link creation runs before a conversation is selected, so it needs its
  // own error/retry state: `sendError` is only rendered inside a thread.
  const [createError, setCreateError] = useState(null)
  const [creatingConv, setCreatingConv] = useState(false)
  const [actingConvId, setActingConvId] = useState(null)
  const [accessActivated, setAccessActivated] = useState(false)

  const contactGate = useContactFeeGate()
  const { ensureAccess: ensureContactAccess } = contactGate
  const {
    accessExpired,
    fee: contactFee,
    durationDays: contactDurationDays,
    isGatedAccount,
    refresh: refreshContactAccess,
    markAccessExpired,
  } = useChatContactAccess({
    enabled: !!user,
    conversationId: selectedConv?.id ?? null,
  })

  const messagesEndRef = useRef(null)
  const fileInputRef = useRef(null)
  // Tracks the live object URL so it can be revoked on replace/switch/unmount.
  const filePreviewUrlRef = useRef(null)
  const lastTypingSentRef = useRef(0)
  const mountedRef = useRef(true)
  const lastMessageIdRef = useRef(null)
  const otherLastReadRef = useRef(null)
  const creatingConvRef = useRef(false)
  // Synchronous in-flight markers: state alone can be stale for a second
  // click fired in the same tick.
  const actingConvRef = useRef(null)
  const sendingConvRef = useRef(null)
  const handledRequestRef = useRef(null)
  const deepLinkRequestRef = useRef(null)
  // Guards async message loads against conversation switches: a response may
  // only be applied while its conversation is still the selected one.
  const selectedIdRef = useRef(null)
  const messagesRequestRef = useRef(0)
  // Deep links can point at a thread outside the first list page; resolve it
  // once instead of showing the empty state.
  const missingConvRef = useRef(null)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    setAccessActivated(false)
  }, [selectedId])

  useEffect(() => {
    const query = window.matchMedia('(max-width: 820px)')
    const handler = (event) => setIsMobile(event.matches)
    query.addEventListener('change', handler)
    return () => query.removeEventListener('change', handler)
  }, [])

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }))
  }, [])

  const handleAvatarError = useCallback((key) => {
    setAvatarErrors((prev) => ({ ...prev, [key]: true }))
  }, [])

  const touchHeartbeat = useCallback(() => {
    chatService.heartbeat().catch(() => {})
  }, [])

  const fetchConversations = useCallback(async ({ silent = false } = {}) => {
    if (!silent) { setLoading(true); setLoadError(null) }
    try {
      const data = await chatService.listConversations({ page: 1, page_size: 100 })
      if (!mountedRef.current) return
      setConversations(extractArray(data))
      setAccessError(false)
      // A successful fetch — including a silent poll — means the inbox is
      // healthy again, so a stale error screen must not outlive it.
      setLoadError(null)
    } catch (error) {
      if (!mountedRef.current) return
      const accessErr = isContactAccessError(error)
      setAccessError(accessErr)
      if (accessErr) markAccessExpired()
      if (!silent) setLoadError(error?.message || 'Could not load conversations.')
    } finally {
      if (mountedRef.current && !silent) setLoading(false)
    }
  }, [markAccessExpired])

  const fetchMessages = useCallback(async (conversationId) => {
    // Never start (or apply) a load for a conversation the user has left.
    if (!conversationId || conversationId !== selectedIdRef.current) return
    const requestId = ++messagesRequestRef.current
    setMessagesLoading(true)
    try {
      const data = await chatService.getMessages(conversationId)
      if (!mountedRef.current) return
      if (requestId !== messagesRequestRef.current || conversationId !== selectedIdRef.current) return
      const items = extractArray(data)
      setMessages(items)
      lastMessageIdRef.current = items[items.length - 1]?.id ?? null
    } catch (error) {
      if (!mountedRef.current) return
      if (requestId !== messagesRequestRef.current || conversationId !== selectedIdRef.current) return
      setSendError(error?.message || 'Could not load messages.')
    } finally {
      if (mountedRef.current && requestId === messagesRequestRef.current) {
        setMessagesLoading(false)
        scrollToBottom()
      }
    }
  }, [scrollToBottom])

  const refreshSelected = useCallback(async (conversationId) => {
    if (document.visibilityState !== 'visible') return
    if (conversationId !== selectedIdRef.current) return
    // Set when this poll starts its own message load, so the finally block can
    // release the loading flag without stomping a newer request.
    let pollRequestId = 0
    try {
      const fresh = await chatService.getConversation(conversationId)
      if (!mountedRef.current || !fresh) return
      if (conversationId !== selectedIdRef.current) return
      setSelectedConv(fresh)
      setConversations((prev) => prev.map((conv) => (conv.id === fresh.id ? fresh : conv)))
      const nextLast = fresh.last_message?.id ?? null
      // Refresh the full message list when a new message arrives OR when the
      // other party's read timestamp advances, so ticks update without waiting
      // for another message.
      const nextOtherRead = fresh.other_last_read_at ?? null
      const readChanged = nextOtherRead !== otherLastReadRef.current
      otherLastReadRef.current = nextOtherRead
      if (nextLast !== lastMessageIdRef.current || readChanged) {
        // Claim a request token before fetching so a slow poll can never
        // overwrite a newer send or conversation switch. lastMessageIdRef is
        // advanced only after this load lands; a failed load must be retried
        // by the next poll instead of pretending the message was seen.
        pollRequestId = ++messagesRequestRef.current
        // Fetch through the messages endpoint so the server advances the
        // read timestamp and returns fresh per-message read receipts.
        const data = await chatService.getMessages(conversationId)
        if (!mountedRef.current) return
        if (pollRequestId !== messagesRequestRef.current || conversationId !== selectedIdRef.current) return
        const items = extractArray(data)
        setMessages(items)
        lastMessageIdRef.current = items[items.length - 1]?.id ?? null
      }
    } catch {
      /* keep current state on transient poll failures */
    } finally {
      // This poll took ownership of the loading flag; a superseded full load
      // will no longer clear it, so do that here when this is still the newest.
      if (mountedRef.current && pollRequestId && pollRequestId === messagesRequestRef.current) {
        setMessagesLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    touchHeartbeat()
    fetchConversations()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchConversations({ silent: true })
    }, LIST_REFRESH_MS)
    return () => clearInterval(interval)
  }, [fetchConversations, touchHeartbeat])

  useEffect(() => {
    const interval = setInterval(() => {
      // A hidden tab is not "present": do not keep last_seen_at fresh in the
      // background, otherwise the user appears online indefinitely.
      if (document.visibilityState === 'visible') touchHeartbeat()
    }, HEARTBEAT_MS)
    return () => clearInterval(interval)
  }, [touchHeartbeat])

  // Deep link support: /chat with { state: { openConversationId } }.
  useEffect(() => {
    const openId = location.state?.openConversationId
    if (openId) {
      setSelectedId(Number(openId))
      navigate(`/chat?conversation=${openId}`, { replace: true })
    }
  }, [location.state, navigate])

  useEffect(() => {
    const conversationId = new URLSearchParams(location.search).get('conversation')
    if (conversationId && /^[1-9]\d*$/.test(conversationId)) {
      setSelectedId(Number(conversationId))
    }
  }, [location.search])

  // Seller → buyer contact. Deep links from a demand (or an offer) arrive as
  // { state: { buyerRequestId, demandTitle, demandImage } }. Create the
  // conversation and post the single automatic first message, which stays
  // locked for the buyer until they accept and reply.
  const startDeepLinkConversation = useCallback((request) => {
    if (!request || creatingConvRef.current) return
    const { buyerRequestId, demandTitle, demandImage } = request

    creatingConvRef.current = true
    setCreatingConv(true)
    handledRequestRef.current = buyerRequestId
    deepLinkRequestRef.current = request
    setCreateError(null)

    chatService.createConversation({ buyer_request: buyerRequestId })
      .then(async (newConv) => {
        if (!mountedRef.current) return
        deepLinkRequestRef.current = null
        setCreateError(null)
        setConversations((prev) => [
          {
            ...newConv,
            buyer_request_title: newConv.buyer_request_title || demandTitle,
            buyer_request_image: newConv.buyer_request_image || demandImage,
          },
          ...prev,
        ])
        setSelectedId(newConv.id)
        selectedIdRef.current = newConv.id
        navigate(`/chat?conversation=${newConv.id}`, { replace: true })
        if (demandTitle) {
          try {
            await chatService.sendMessage(newConv.id, {
              content: `I am interested in your demand for "${demandTitle}".`,
            })
            await fetchMessages(newConv.id)
            await fetchConversations({ silent: true })
          } catch {
            // The conversation exists; the seller can retry from the composer.
          }
        }
      })
      .catch((error) => {
        if (!mountedRef.current) return
        const accessRequired = isContactAccessError(error) || Boolean(error?.data?.wallet)
        if (accessRequired) markAccessExpired()
        const message = error?.data?.wallet
          || error?.data?.detail
          || error?.data?.buyer_request
          || error?.message
        // Keep the request so the empty-state screen can offer a retry; the
        // handled marker still stops the effect from auto-retrying in a loop.
        setCreateError(
          typeof message === 'string' ? message : 'Could not start this conversation.',
        )
        navigate('/chat', { replace: true })
      })
      .finally(() => {
        creatingConvRef.current = false
        if (mountedRef.current) setCreatingConv(false)
      })
  }, [fetchMessages, fetchConversations, markAccessExpired, navigate])

  const retryDeepLinkConversation = useCallback(() => {
    if (!deepLinkRequestRef.current) return
    startDeepLinkConversation(deepLinkRequestRef.current)
  }, [startDeepLinkConversation])

  const dismissCreateError = useCallback(() => {
    setCreateError(null)
    deepLinkRequestRef.current = null
  }, [])

  useEffect(() => {
    const buyerRequestId = location.state?.buyerRequestId
    if (!buyerRequestId || loading) return
    if (handledRequestRef.current === buyerRequestId) return

    const existing = conversations.find(
      (conv) => String(conv.buyer_request) === String(buyerRequestId),
    )
    if (existing) {
      handledRequestRef.current = buyerRequestId
      setSelectedId(existing.id)
      navigate(`/chat?conversation=${existing.id}`, { replace: true })
      return
    }
    if (creatingConvRef.current) return

    startDeepLinkConversation({
      buyerRequestId,
      demandTitle: location.state?.demandTitle ?? '',
      demandImage: location.state?.demandImage ?? null,
    })
  }, [location.state, location.pathname, conversations, loading, startDeepLinkConversation, navigate])

  useEffect(() => {
    selectedIdRef.current = selectedId
    if (!selectedId) {
      messagesRequestRef.current += 1
      setMessages([])
      setMessagesLoading(false)
      return undefined
    }
    // Drop the previous thread right away: its messages must never render under
    // the new header while this conversation's fetch is in flight.
    messagesRequestRef.current += 1
    setMessages([])
    setMessagesLoading(true)
    otherLastReadRef.current = null
    lastMessageIdRef.current = null
    setDraft('')
    setSendError(null)
    // Attachments and drafts are thread-local: never carry them across.
    if (filePreviewUrlRef.current) URL.revokeObjectURL(filePreviewUrlRef.current)
    filePreviewUrlRef.current = null
    setSelectedFile(null)
    setFilePreviewUrl(null)
    fetchMessages(selectedId)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refreshSelected(selectedId)
    }, PRESENCE_REFRESH_MS)
    return () => clearInterval(interval)
  }, [selectedId, fetchMessages, refreshSelected])

  useEffect(() => {
    if (!selectedId) {
      missingConvRef.current = null
      setSelectedConv(null)
      return
    }
    const fromList = conversations.find((conv) => conv.id === selectedId)
    if (fromList) {
      missingConvRef.current = null
      setSelectedConv((prev) => (prev?.id === selectedId ? prev : fromList))
      if (!otherLastReadRef.current) otherLastReadRef.current = fromList.other_last_read_at ?? null
      return
    }
    // The thread may not be on the first list page (deep links from the dock,
    // or an inbox with more than 100 conversations). Fetch its metadata
    // directly so the header and messages can render.
    if (missingConvRef.current === selectedId) return
    missingConvRef.current = selectedId
    chatService.getConversation(selectedId)
      .then((fresh) => {
        if (!mountedRef.current || !fresh) return
        if (selectedIdRef.current !== selectedId) return
        missingConvRef.current = null
        setSelectedConv(fresh)
        setConversations((prev) => (
          prev.some((conv) => conv.id === fresh.id)
            ? prev.map((conv) => (conv.id === fresh.id ? fresh : conv))
            : [fresh, ...prev]
        ))
        if (!otherLastReadRef.current) otherLastReadRef.current = fresh.other_last_read_at ?? null
      })
      .catch(() => {
        if (missingConvRef.current === selectedId) missingConvRef.current = null
      })
  }, [selectedId, conversations])

  useEffect(() => { scrollToBottom() }, [messages, scrollToBottom])

  const handleSelect = (conversation) => {
    // Update the guard synchronously so an in-flight load for the previous
    // conversation cannot land between this click and the effect below.
    selectedIdRef.current = conversation.id
    messagesRequestRef.current += 1
    setSelectedId(conversation.id)
    setSelectedConv(conversation)
    setMessages([])
    setMessagesLoading(true)
    setDraft('')
    setSendError(null)
    // A pending attachment belongs to the thread it was picked in; carrying it
    // into the next conversation would send the wrong file there.
    if (filePreviewUrlRef.current) URL.revokeObjectURL(filePreviewUrlRef.current)
    filePreviewUrlRef.current = null
    setSelectedFile(null)
    setFilePreviewUrl(null)
    lastMessageIdRef.current = null
    otherLastReadRef.current = null
    setConversations((prev) => prev.map((conv) => (
      conv.id === conversation.id ? { ...conv, unread_count: 0 } : conv
    )))
    navigate(`/chat?conversation=${conversation.id}`, { replace: true })
    if (isMobile) window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleDraftChange = (value) => {
    setDraft(value)
    if (!selectedConv || selectedConv.status !== 'active') return
    const now = Date.now()
    if (now - lastTypingSentRef.current > TYPING_THROTTLE_MS) {
      lastTypingSentRef.current = now
      chatService.setTyping(selectedConv.id).catch(() => {})
    }
  }

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setSendError('File size must not exceed 2MB.')
      event.target.value = ''
      return
    }
    if (filePreviewUrlRef.current) URL.revokeObjectURL(filePreviewUrlRef.current)
    const previewUrl = URL.createObjectURL(file)
    filePreviewUrlRef.current = previewUrl
    setSelectedFile(file)
    setFilePreviewUrl(previewUrl)
    event.target.value = ''
  }

  const removeFile = () => {
    if (filePreviewUrlRef.current) URL.revokeObjectURL(filePreviewUrlRef.current)
    filePreviewUrlRef.current = null
    setSelectedFile(null)
    setFilePreviewUrl(null)
  }

  const handleSend = async () => {
    if (!selectedConv || sendingConvRef.current === selectedConv.id) return
    const text = draft.trim()
    if (!text && !selectedFile) return
    const conversationId = selectedConv.id
    sendingConvRef.current = conversationId
    setSendError(null)
    const wasRejected = selectedConv.status === 'rejected'
    const tempId = -Date.now()
    const optimistic = {
      id: tempId,
      conversation: conversationId,
      sender: currentUserEmail,
      content: text,
      created_at: new Date().toISOString(),
      attachment: selectedFile ? filePreviewUrl : null,
      is_read: false,
    }
    setMessages((prev) => [...prev, optimistic])
    setDraft('')
    setSendingConvId(conversationId)
    try {
      if (selectedFile) {
        const formData = new FormData()
        formData.append('content', text)
        formData.append('attachment', selectedFile)
        await chatService.sendMessageWithAttachment(conversationId, formData)
        // The attachment belongs to the thread that sent it: clear it only if
        // the user has not moved on and picked something in another thread.
        if (selectedIdRef.current === conversationId) removeFile()
      } else {
        await chatService.sendMessage(conversationId, { content: text })
      }
      if (wasRejected) {
        // The retry reopens the conversation as a fresh pending request. Mirror
        // the server immediately so the retry composer cannot send a second
        // opening message before the next poll.
        const patch = {
          status: 'pending',
          rejection_count: rejectionCount >= 3 ? 0 : rejectionCount,
        }
        setSelectedConv((prev) => (prev?.id === conversationId ? { ...prev, ...patch } : prev))
        setConversations((prev) => prev.map((conv) => (
          conv.id === conversationId ? { ...conv, ...patch } : conv
        )))
      }
      // No-op when the user has already opened another conversation.
      await fetchMessages(conversationId)
      setConversations((prev) => prev.map((conv) => (
        conv.id === conversationId
          ? { ...conv, last_message: { ...optimistic, id: optimistic.id }, updated_at: optimistic.created_at }
          : conv
      )))
    } catch (error) {
      setMessages((prev) => prev.filter((msg) => msg.id !== tempId))
      if (isContactAccessError(error)) markAccessExpired()
      // The draft/error belong to the conversation that was open when the send
      // started; never leak them into a thread the user has moved to.
      if (selectedIdRef.current === conversationId) {
        setDraft(text)
        if (isContactAccessError(error)) {
          setSendError('Your contact access has expired. Renew access to keep messaging.')
        } else {
          setSendError(error?.data?.detail || error?.message || 'Message failed to send.')
        }
      }
    } finally {
      if (sendingConvRef.current === conversationId) sendingConvRef.current = null
      if (mountedRef.current) {
        // Only release this thread's send flag; a send started elsewhere must
        // not unlock (or lock) the thread the user is now reading.
        setSendingConvId((prev) => (prev === conversationId ? null : prev))
      }
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSend()
    }
  }

  // Accept/reject are single-flight per conversation: a double click (or a
  // click on both buttons) must not post the decision twice.
  const beginAction = (conversationId) => {
    if (actingConvRef.current === conversationId) return false
    actingConvRef.current = conversationId
    setActingConvId(conversationId)
    return true
  }

  const endAction = (conversationId) => {
    if (actingConvRef.current === conversationId) actingConvRef.current = null
    if (mountedRef.current) {
      setActingConvId((prev) => (prev === conversationId ? null : prev))
    }
  }

  // A 404/409 on a decision means the server already moved past `pending`
  // (another tab/device got there first). Resync silently rather than showing
  // a misleading "could not accept/reject" error for a stale click.
  const isDecisionConflict = (error) => error?.status === 404 || error?.status === 409

  const syncAfterDecisionConflict = async (conversationId) => {
    try {
      const fresh = await chatService.getConversation(conversationId)
      if (!mountedRef.current || !fresh) return false
      if (selectedIdRef.current === conversationId) {
        setSelectedConv(fresh)
        setConversations((prev) => prev.map((conv) => (conv.id === fresh.id ? fresh : conv)))
        await fetchMessages(conversationId)
      }
      return true
    } catch {
      return false
    }
  }

  const handleAccept = async () => {
    // Only a still-pending thread can be decided; a stale render must not fire
    // a request the server has already moved past.
    if (!selectedConv || selectedConv.status !== 'pending' || !beginAction(selectedConv.id)) return
    const conversationId = selectedConv.id
    try {
      const updated = await chatService.acceptConversation(conversationId)
      setSelectedConv((prev) => (prev?.id === conversationId ? { ...prev, ...(updated || {}), status: 'active' } : prev))
      setConversations((prev) => prev.map((conv) => (conv.id === conversationId ? { ...conv, ...(updated || {}), status: 'active' } : conv)))
      await fetchMessages(conversationId)
      await refreshSelected(conversationId)
    } catch (error) {
      if (selectedIdRef.current === conversationId) {
        const handled = isDecisionConflict(error) && await syncAfterDecisionConflict(conversationId)
        if (!handled) {
          setSendError(error?.data?.detail || error?.message || 'Could not accept this request.')
        }
      }
    } finally {
      endAction(conversationId)
    }
  }

  const handleReject = async () => {
    if (!selectedConv || selectedConv.status !== 'pending' || !beginAction(selectedConv.id)) return
    const conversationId = selectedConv.id
    try {
      const updated = await chatService.rejectConversation(conversationId)
      setSelectedConv((prev) => (prev?.id === conversationId ? {
        ...prev,
        ...(updated || {}),
        status: 'rejected',
        rejected_at: updated?.rejected_at || new Date().toISOString(),
        rejection_count: updated?.rejection_count ?? (prev?.rejection_count || 0) + 1,
      } : prev))
      await fetchMessages(conversationId)
      await fetchConversations({ silent: true })
    } catch (error) {
      if (selectedIdRef.current === conversationId) {
        const handled = isDecisionConflict(error) && await syncAfterDecisionConflict(conversationId)
        if (!handled) {
          setSendError(error?.data?.detail || error?.message || 'Could not reject this request.')
        }
      }
    } finally {
      endAction(conversationId)
    }
  }

  // Renewal uses the existing contact-fee flow: it opens the payment modal
  // when access is missing, then refreshes the inbox and open thread.
  const handleRenewAccess = useCallback(() => {
    const pendingRequest = deepLinkRequestRef.current
    const relationship = pendingRequest?.buyerRequestId
      ? { buyer_request_id: pendingRequest.buyerRequestId }
      : selectedId ? { conversation_id: selectedId } : undefined
    ensureContactAccess(async () => {
      if (pendingRequest) {
        startDeepLinkConversation(pendingRequest)
        return
      }
      await refreshContactAccess()
      await fetchConversations({ silent: true })
      if (selectedId) await fetchMessages(selectedId)
    }, relationship, {
      onSuccess: () => setAccessActivated(true),
    })
  }, [
    ensureContactAccess, fetchConversations, fetchMessages, refreshContactAccess,
    selectedId, startDeepLinkConversation,
  ])

  const filteredConversations = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return conversations
    return conversations.filter((conv) => {
      const other = getOtherParty(conv, currentUserEmail)
      return (
        other.name.toLowerCase().includes(query)
        || String(other.email || '').toLowerCase().includes(query)
        || String(conv.buyer_request_title || '').toLowerCase().includes(query)
        || String(conv.last_message?.content || '').toLowerCase().includes(query)
      )
    })
  }, [conversations, currentUserEmail, search])

  const groupedMessages = useMemo(() => {
    const groups = []
    let lastDay = null
    for (const message of messages) {
      const day = getDayLabel(message.created_at)
      if (day !== lastDay) {
        groups.push({ type: 'divider', key: `day-${day}`, label: day })
        lastDay = day
      }
      groups.push({ type: 'message', key: `msg-${message.id}`, message })
    }
    return groups
  }, [messages])

  const selectedOther = selectedConv ? getOtherParty(selectedConv, currentUserEmail) : null
  const selectedOtherRole = selectedConv
    ? String(selectedConv.buyer || '').toLowerCase() === String(currentUserEmail).toLowerCase()
      ? 'Seller'
      : 'Buyer'
    : ''
  const hasSellerSent = selectedConv && messages.some((message) => message.sender === currentUserEmail)
  const isSeller = selectedConv?.seller === currentUserEmail
  const rejectionRemaining = selectedConv ? getRejectionRemaining(selectedConv.rejected_at) : 0
  const rejectionCount = selectedConv?.rejection_count ?? 0
  const remainingAttempts = Math.max(0, 3 - rejectionCount)
  const isRejectedBlocked = isSeller && rejectionCount >= 3 && rejectionRemaining > 0
  const canSend = selectedConv?.status === 'active'
  // While pending the seller may send exactly one opening message; the buyer
  // can only reply after accepting.
  const canSendOpening = selectedConv?.status === 'pending' && isSeller && !hasSellerSent
  // A rejected seller may retry with a fresh opening message, unless the 24h
  // block after three rejections is still running.
  const canRetryRejected = selectedConv?.status === 'rejected' && isSeller && !isRejectedBlocked
  const canCompose = canSend || canSendOpening || canRetryRejected
  const isRetrying = canRetryRejected
  const composerBlockedByAccess = isGatedAccount && accessExpired
  const sendingThisThread = selectedConv != null && sendingConvId === selectedConv.id
  const actingThisThread = selectedConv != null && actingConvId === selectedConv.id
  const unreadTotal = conversations.reduce((total, conv) => total + (conv.unread_count || 0), 0)

  return (
    <div className={`chat-app${isMobile ? ' chat-app--mobile' : ''}`}>
      <aside className={`chat-sidebar${selectedId && isMobile ? ' chat-sidebar--hidden' : ''}`}>
        <header className="chat-sidebar-head">
          <div className="chat-sidebar-title-row">
            <div>
              <h2><MessageCircle size={20} /> Chat</h2>
              <p>Buyer and seller conversations</p>
            </div>
            {unreadTotal > 0 && <span className="chat-total-badge">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
          </div>
          <label className="chat-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search people, requests or messages"
              aria-label="Search conversations"
            />
            {search && (
              <button type="button" className="chat-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
                <X size={14} />
              </button>
            )}
          </label>
        </header>

        {accessActivated && (
          <div className="chat-call-access-success chat-call-access-success--page" role="status">
            Contact access activated for 72 hours. You can continue messaging and calling.
            <button type="button" onClick={() => setAccessActivated(false)} aria-label="Dismiss contact access confirmation">
              <X size={14} />
            </button>
          </div>
        )}

        {accessExpired && isGatedAccount && (
          <ChatContactAccessBanner
            onRenew={handleRenewAccess}
            prefix="chat"
            fee={contactFee}
            durationDays={contactDurationDays}
          />
        )}

        <div className="chat-list" role="list">
          {loading ? (
            <div className="chat-state"><div className="chat-spinner" /><span>Loading conversations…</span></div>
          ) : loadError ? (
            <div className="chat-state chat-state--error">
              <p>{loadError}</p>
              <div className="chat-state-actions">
                {accessError && (
                  <button type="button" className="chat-btn chat-btn--primary" onClick={handleRenewAccess}>
                    Renew access
                  </button>
                )}
                <button
                  type="button"
                  className={`chat-btn${accessError ? '' : ' chat-btn--primary'}`}
                  onClick={() => fetchConversations()}
                >
                  <RefreshCw size={15} /> Retry
                </button>
              </div>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="chat-state">
              <MessageSquare size={36} />
              <h3>{search ? 'No matches' : 'No conversations yet'}</h3>
              <p>{search ? 'Try a different name, request or message.' : 'Chats appear here after a seller contacts a buyer about a request.'}</p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const other = getOtherParty(conv, currentUserEmail)
              const avatarKey = `row-${conv.id}`
              const showAvatar = other.avatar && !avatarErrors[avatarKey]
              const unread = (conv.unread_count || 0) > 0
              return (
                <button
                  key={conv.id}
                  type="button"
                  role="listitem"
                  className={`chat-row${selectedId === conv.id ? ' chat-row--active' : ''}${unread ? ' chat-row--unread' : ''}`}
                  onClick={() => handleSelect(conv)}
                >
                  <span className="chat-avatar-wrap">
                    <span className="chat-avatar" style={{ background: showAvatar ? 'transparent' : other.color }}>
                      {showAvatar
                        ? <img src={other.avatar} alt="" onError={() => handleAvatarError(avatarKey)} />
                        : other.name.charAt(0).toUpperCase()}
                    </span>
                    <PresenceDot online={other.online} />
                  </span>
                  <span className="chat-row-main">
                    <span className="chat-row-top">
                      <span className="chat-row-name">{other.name}</span>
                      <span className="chat-row-time">{conv.last_message ? formatRelativeTime(conv.last_message.created_at) : ''}</span>
                    </span>
                    <span className="chat-row-bottom">
                      <span className="chat-row-preview">
                        {other.typing ? <em className="chat-typing-inline">typing…</em> : conversationPreview(conv)}
                      </span>
                      {unread && <span className="chat-row-badge">{conv.unread_count > 99 ? '99+' : conv.unread_count}</span>}
                    </span>
                    <span className="chat-row-meta">
                      <span className={`chat-row-presence${other.online ? ' chat-row-presence--online' : ''}`}>
                        {other.online ? 'Online now' : formatLastSeen(other.lastSeenAt)}
                      </span>
                      {conv.buyer_request_title && <span className="chat-row-request">{conv.buyer_request_title}</span>}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </div>
      </aside>

      <main className="chat-main">
        {!selectedConv ? (
          createError ? (
            <div className="chat-empty">
              <span className="chat-empty-icon chat-empty-icon--error">
                <AlertCircle size={42} />
              </span>
              <h3>Could not start this conversation</h3>
              <p className="chat-empty-error">{createError}</p>
              <div className="chat-empty-actions">
                <button
                  type="button"
                  className="chat-btn chat-btn--primary"
                  onClick={retryDeepLinkConversation}
                  disabled={creatingConv}
                >
                  <RefreshCw size={15} /> {creatingConv ? 'Retrying…' : 'Retry'}
                </button>
                {accessExpired && isGatedAccount && (
                  <button type="button" className="chat-btn" onClick={handleRenewAccess}>
                    Renew access
                  </button>
                )}
                <button type="button" className="chat-btn" onClick={dismissCreateError}>
                  Dismiss
                </button>
              </div>
            </div>
          ) : (
            <div className="chat-empty">
              <span className="chat-empty-icon"><MessageCircle size={46} /></span>
              <h3>Your chats, together</h3>
              <p>Pick a conversation to see messages, presence and delivery status.</p>
              {!loading && !loadError && conversations.length > 0 && (
                <span className="chat-empty-hint">{conversations.length} conversation{conversations.length === 1 ? '' : 's'} available</span>
              )}
            </div>
          )
        ) : (
          <>
            <header className="chat-header">
              {isMobile && (
                <button
                  type="button"
                  className="chat-icon-btn"
                  onClick={() => {
                    setSelectedId(null)
                    navigate('/chat', { replace: true })
                  }}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={19} />
                </button>
              )}
              <span className="chat-avatar-wrap chat-avatar-wrap--header">
                <span
                  className="chat-avatar chat-avatar--header"
                  style={{ background: selectedOther.avatar && !avatarErrors[`header-${selectedConv.id}`] ? 'transparent' : selectedOther.color }}
                >
                  {selectedOther.avatar && !avatarErrors[`header-${selectedConv.id}`]
                    ? <img src={selectedOther.avatar} alt="" onError={() => handleAvatarError(`header-${selectedConv.id}`)} />
                    : selectedOther.name.charAt(0).toUpperCase()}
                </span>
                <PresenceDot online={selectedOther.online} large />
              </span>
              <div className="chat-header-info">
                <div className="chat-header-name">{selectedOther.name}</div>
                <div className="chat-header-sub">
                  <PresenceLabel online={selectedOther.online} lastSeenAt={selectedOther.lastSeenAt} />
                  <span className="chat-header-divider">·</span>
                  <span>{selectedConv.order ? `Order #${selectedConv.order}` : `Conversation #${selectedConv.id}`}</span>
                  {selectedConv.status === 'pending' && <span className="chat-status-pill chat-status-pill--pending">Pending</span>}
                  {selectedConv.status === 'rejected' && <span className="chat-status-pill chat-status-pill--rejected">Rejected</span>}
                  {selectedConv.status === 'active' && <span className="chat-status-pill chat-status-pill--active">Active</span>}
                </div>
              </div>
              {selectedConv.status === 'active' && (
                <CallPanel
                  key={selectedConv.id}
                  conversationId={selectedConv.id}
                  otherPartyName={selectedOther.name}
                  otherPartyAvatar={selectedOther.avatar}
                  otherPartyRole={selectedOtherRole}
                  demandTitle={selectedConv.buyer_request_title}
                  contactFee={contactFee ?? 500}
                  contactDurationDays={contactDurationDays ?? 3}
                  onRequireContactAccess={(onActivated) => ensureContactAccess(
                    null,
                    { conversation_id: selectedConv.id },
                    {
                      scope: 'call',
                      onSuccess: async () => {
                        await refreshContactAccess()
                        onActivated?.()
                      },
                    },
                  )}
                />
              )}
            </header>

            {(selectedConv.status === 'pending' || selectedConv.status === 'rejected') && selectedConv.buyer_request_title && (
              <div className="chat-demand-banner">
                <span className="chat-demand-image">
                  {selectedConv.buyer_request_image && !avatarErrors[`demand-${selectedConv.id}`]
                    ? <img src={selectedConv.buyer_request_image} alt="" onError={() => handleAvatarError(`demand-${selectedConv.id}`)} />
                    : <Inbox size={22} />}
                </span>
                <span className="chat-demand-copy">
                  <span className="chat-demand-label">Buyer request</span>
                  <span className="chat-demand-title">{selectedConv.buyer_request_title}</span>
                </span>
                {selectedConv.status === 'pending' && selectedConv.buyer === currentUserEmail && (
                  <span className="chat-demand-actions">
                    <button type="button" className="chat-btn chat-btn--primary" onClick={handleAccept} disabled={actingThisThread}>Accept</button>
                    <button type="button" className="chat-btn" onClick={handleReject} disabled={actingThisThread}>Reject</button>
                  </span>
                )}
              </div>
            )}

            <div className="chat-messages">
              {messagesLoading && messages.length === 0 ? (
                <div className="chat-state"><div className="chat-spinner" /><span>Loading messages…</span></div>
              ) : groupedMessages.length === 0 ? (
                <div className="chat-state">
                  <MessageSquare size={32} />
                  <h3>No messages yet</h3>
                  <p>Messages will appear here.</p>
                </div>
              ) : (
                groupedMessages.map((item, index) => {
                  if (item.type === 'divider') {
                    return <div key={item.key} className="chat-day-divider"><span>{item.label}</span></div>
                  }
                  const { message } = item
                  const isSent = message.sender === currentUserEmail
                  const isFirst = messages[0]?.id === message.id
                  const locked = selectedConv.status === 'pending'
                    && selectedConv.buyer === currentUserEmail
                    && !isSent
                  return (
                    <MessageBubble
                      key={item.key}
                      msg={message}
                      isSent={isSent}
                      locked={locked}
                      isLast={index === groupedMessages.length - 1}
                      demandCard={isFirst && !!selectedConv.buyer_request_title}
                      demandImage={selectedConv.buyer_request_image}
                      demandTitle={selectedConv.buyer_request_title}
                    />
                  )
                })
              )}

              {selectedOther.typing && (
                <div className="chat-typing-row">
                  <span className="chat-typing-bubble"><span /><span /><span /></span>
                  <span className="chat-typing-label">{selectedOther.name} is typing…</span>
                </div>
              )}

              {selectedConv.status === 'pending' && selectedConv.buyer === currentUserEmail && (
                <div className="chat-lock-overlay">
                  <div className="chat-lock-card">
                    <span className="chat-lock-icon"><MessageCircle size={22} /></span>
                    <h3>Message request</h3>
                    <p>A seller is interested in your request. Accept to read the message and reply.</p>
                    <div className="chat-lock-actions">
                      <button type="button" className="chat-btn chat-btn--primary" onClick={handleAccept} disabled={actingThisThread}>Accept</button>
                      <button type="button" className="chat-btn" onClick={handleReject} disabled={actingThisThread}>Reject</button>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {sendError && (
              <div className="chat-error-bar" role="alert">
                <span>{sendError}</span>
                <button type="button" onClick={() => setSendError(null)} aria-label="Dismiss error"><X size={14} /></button>
              </div>
            )}

            {composerBlockedByAccess ? (
              <ChatContactAccessBanner
                onRenew={handleRenewAccess}
                prefix="chat"
                fee={contactFee}
                durationDays={contactDurationDays}
              />
            ) : isRejectedBlocked ? (
              <div className="chat-banner chat-banner--warning">You have been blocked for 24h after 3 rejections — {formatRemaining(rejectionRemaining)}</div>
            ) : canCompose ? (
              <div className="chat-composer">
                {isRetrying && (
                  <div className="chat-retry-hint">
                    {remainingAttempts > 0
                      ? `Request rejected — ${remainingAttempts} of 3 attempts remaining. Send a message to try again.`
                      : 'Request rejected — send a message to try again.'}
                  </div>
                )}
                {selectedFile && (
                  <div className="chat-attachment-preview">
                    <span className="chat-attachment-preview-main">
                      {filePreviewUrl && selectedFile?.type?.startsWith('image/')
                        ? <img src={filePreviewUrl} alt="preview" />
                        : selectedFile?.type?.startsWith('video/')
                          ? <Video size={18} />
                          : selectedFile?.type?.startsWith('audio/')
                            ? <Headphones size={18} />
                            : <FileText size={18} />}
                      <span className="chat-attachment-preview-name">{selectedFile?.name}</span>
                    </span>
                    <button type="button" onClick={removeFile} aria-label="Remove attachment"><X size={14} /></button>
                  </div>
                )}
                <div className="chat-composer-row">
                  <textarea
                    className="chat-input"
                    rows={1}
                    value={draft}
                    onChange={(event) => handleDraftChange(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={selectedFile ? 'Add a caption…' : 'Type a message…'}
                    maxLength={MAX_MESSAGE_LENGTH}
                    aria-label="Message"
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*"
                    onChange={handleFileSelect}
                    style={{ display: 'none' }}
                  />
                  <button type="button" className="chat-icon-btn" title="Attach file" onClick={() => fileInputRef.current?.click()}>
                    <Paperclip size={18} />
                  </button>
                  <button
                    type="button"
                    className="chat-send-btn"
                    onClick={handleSend}
                    disabled={sendingThisThread || (!draft.trim() && !selectedFile)}
                    aria-label="Send message"
                  >
                    <Send size={17} />
                  </button>
                </div>
              </div>
            ) : selectedConv.status === 'pending' && selectedConv.buyer === currentUserEmail ? (
              <div className="chat-banner chat-banner--actions">
                <span>Accept this request to reply.</span>
                <span className="chat-banner-actions">
                  <button type="button" className="chat-btn chat-btn--primary" onClick={handleAccept} disabled={actingThisThread}>Accept</button>
                  <button type="button" className="chat-btn" onClick={handleReject} disabled={actingThisThread}>Reject</button>
                </span>
              </div>
            ) : selectedConv.status === 'pending' && selectedConv.seller === currentUserEmail && hasSellerSent ? (
              <div className="chat-banner">Request sent — waiting for the buyer to accept.</div>
            ) : selectedConv.status === 'pending' ? (
              <div className="chat-banner">Send a message to start the conversation request.</div>
            ) : selectedConv.status === 'rejected' && selectedConv.buyer === currentUserEmail ? (
              <div className="chat-banner">You rejected this request.</div>
            ) : (
              <div className="chat-banner">Conversation is not active.</div>
            )}
          </>
        )}
      </main>

      <ContactFeeModal gate={contactGate} />
    </div>
  )
}
