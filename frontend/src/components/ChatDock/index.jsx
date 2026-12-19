import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, MessageCircle, Minus } from 'lucide-react'

import { chatService } from '../../services'
import { useApp } from '../../context/AppContext'
import ContactFeeModal from '../ContactFeeGate'
import { useContactFeeGate } from '../ContactFeeGate/useContactFeeGate'
import {
  isContactAccessError,
  useChatContactAccess,
} from '../ChatContactAccess/useChatContactAccess'
import ChatDockList from './ChatDockList'
import ChatDockThread from './ChatDockThread'
import { extractArray, getOtherParty } from './chatDockUtils'
import './ChatDock.css'

const LIST_REFRESH_OPEN_MS = 30_000
const LIST_REFRESH_CLOSED_MS = 60_000
const THREAD_REFRESH_MS = 6_000
const HEARTBEAT_MS = 30_000
const TYPING_THROTTLE_MS = 2_500
const CONVERSATION_PAGE_SIZE = 100
// Safety valve for a pathological paginator; the list itself is unbounded.
const MAX_CONVERSATION_PAGES = 10

const OPEN_STORAGE_KEY = 'chatDockOpen'

function readStoredOpen() {
  try {
    return window.sessionStorage.getItem(OPEN_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function storeOpen(open) {
  try {
    window.sessionStorage.setItem(OPEN_STORAGE_KEY, open ? '1' : '0')
  } catch {
    /* storage can be blocked; the dock still works for this session */
  }
}

/**
 * Popup chat dock pinned to the lower-left of the app shell.
 *
 * It reuses the same `chatService` endpoints and the same rules as the full
 * `/chat` page, but keeps its own local state so `/messages` and `/chat` stay
 * untouched. The dock is pinned to the lower-left of the viewport on every
 * device size and is hidden on `/chat` and `/admin` (those routes already own
 * the messaging surface).
 */
export default function ChatDock() {
  const location = useLocation()
  const { user, isAuthenticated } = useApp()
  const currentUserEmail = user?.email ?? ''

  const pathname = location.pathname || ''
  const routeHidden = pathname === '/chat' || pathname.startsWith('/chat/')
    || pathname === '/admin' || pathname.startsWith('/admin/')

  const [isOpen, setIsOpen] = useState(readStoredOpen)
  const [view, setView] = useState('list')
  const [conversations, setConversations] = useState([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState(null)
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [selectedConv, setSelectedConv] = useState(null)
  const [messages, setMessages] = useState([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [draft, setDraft] = useState('')
  const [sendingConvId, setSendingConvId] = useState(null)
  const [sendError, setSendError] = useState(null)
  const [acting, setActing] = useState(false)
  const [accessError, setAccessError] = useState(false)

  const mountedRef = useRef(false)
  const lastTypingSentRef = useRef(0)
  const lastMessageIdRef = useRef(null)
  const otherLastReadRef = useRef(null)
  const panelRef = useRef(null)
  const launcherRef = useRef(null)
  // Async message loads may only be applied while their conversation is still
  // the one open in the dock.
  const selectedIdRef = useRef(null)
  const messagesRequestRef = useRef(0)
  // Synchronous in-flight markers: state alone can be stale for a second
  // click fired in the same tick.
  const sendingConvRef = useRef(null)
  const actingRef = useRef(null)

  const enabled = isAuthenticated && !routeHidden

  const contactGate = useContactFeeGate()
  const { ensureAccess: ensureContactAccess } = contactGate
  const {
    accessExpired,
    isGatedAccount,
    refresh: refreshContactAccess,
    markAccessExpired,
  } = useChatContactAccess({ enabled, conversationId: selectedId })

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => { storeOpen(isOpen) }, [isOpen])

  // Close when navigating to a route where the dock is not allowed.
  useEffect(() => {
    if (routeHidden) setIsOpen(false)
  }, [routeHidden])

  const touchHeartbeat = useCallback(() => {
    chatService.heartbeat().catch(() => {})
  }, [])

  const fetchConversations = useCallback(async ({ silent = false } = {}) => {
    if (!mountedRef.current) return
    if (!silent) { setListLoading(true); setListError(null) }
    try {
      // The API paginates conversations. Requesting page 1 with a large
      // page_size used to cap the dock at the first page (20 rows); walk the
      // pages instead so every thread is reachable.
      const collected = []
      for (let page = 1; page <= MAX_CONVERSATION_PAGES; page += 1) {
        let data
        try {
          data = await chatService.listConversations({
            page,
            page_size: CONVERSATION_PAGE_SIZE,
          })
        } catch (error) {
          if (page === 1) throw error
          // Keep the pages already loaded instead of blanking the whole list.
          break
        }
        collected.push(...extractArray(data))
        // A bare array (old contract / tests) has no next page.
        if (Array.isArray(data) || !data?.next) break
      }
      if (!mountedRef.current) return
      const byId = new Map(collected.map((conv) => [conv.id, conv]))
      setConversations([...byId.values()])
      setAccessError(false)
      // Silent polls can recover from a failed first load; drop the stale error
      // so the list renders instead of staying on the error screen.
      setListError(null)
    } catch (error) {
      if (!mountedRef.current) return
      const accessErr = isContactAccessError(error)
      setAccessError(accessErr)
      if (accessErr) markAccessExpired()
      if (!silent) setListError(error?.message || 'Could not load conversations.')
    } finally {
      if (mountedRef.current && !silent) setListLoading(false)
    }
  }, [markAccessExpired])

  const fetchMessages = useCallback(async (conversationId) => {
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
      if (isContactAccessError(error)) markAccessExpired()
      setSendError(error?.message || 'Could not load messages.')
    } finally {
      if (mountedRef.current && requestId === messagesRequestRef.current) setMessagesLoading(false)
    }
  }, [markAccessExpired])

  const refreshSelected = useCallback(async (conversationId) => {
    if (document.visibilityState !== 'visible') return
    if (conversationId !== selectedIdRef.current) return
    let pollRequestId = 0
    try {
      const fresh = await chatService.getConversation(conversationId)
      if (!mountedRef.current || !fresh) return
      if (conversationId !== selectedIdRef.current) return
      setSelectedConv(fresh)
      setConversations((prev) => prev.map((conv) => (conv.id === fresh.id ? fresh : conv)))

      const nextLast = fresh.last_message?.id ?? null
      const nextOtherRead = fresh.other_last_read_at ?? null
      const readChanged = nextOtherRead !== otherLastReadRef.current
      otherLastReadRef.current = nextOtherRead
      if (nextLast !== lastMessageIdRef.current || readChanged) {
        // Claim a request token before fetching so a slow poll can never
        // overwrite a newer send, switch, or full thread load. Advance
        // lastMessageIdRef only once this response has landed.
        pollRequestId = ++messagesRequestRef.current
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
      // A superseded full load no longer clears the flag, so release it here
      // when this poll is still the newest request.
      if (mountedRef.current && pollRequestId && pollRequestId === messagesRequestRef.current) {
        setMessagesLoading(false)
      }
    }
  }, [])

  // Presence heartbeat + conversation polling. The list refresh is slower while
  // the panel is collapsed; both pause when the tab is hidden.
  useEffect(() => {
    if (!enabled) return undefined
    touchHeartbeat()
    fetchConversations({ silent: conversations.length > 0 })

    const listInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchConversations({ silent: true })
    }, isOpen ? LIST_REFRESH_OPEN_MS : LIST_REFRESH_CLOSED_MS)

    const heartbeatInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') touchHeartbeat()
    }, HEARTBEAT_MS)

    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchConversations({ silent: true })
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearInterval(listInterval)
      window.clearInterval(heartbeatInterval)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // `conversations.length` is read once to decide the initial spinner state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isOpen, touchHeartbeat, fetchConversations])

  // Thread polling while a conversation is open in the panel.
  useEffect(() => {
    if (!enabled || !isOpen || view !== 'thread' || !selectedId) return undefined
    fetchMessages(selectedId)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshSelected(selectedId)
    }, THREAD_REFRESH_MS)
    return () => window.clearInterval(interval)
  }, [enabled, isOpen, view, selectedId, fetchMessages, refreshSelected])

  // Keep the selected conversation in sync with list refreshes.
  useEffect(() => {
    if (!selectedId) return
    const fromList = conversations.find((conv) => conv.id === selectedId)
    if (fromList) {
      setSelectedConv((prev) => (prev?.id === selectedId ? prev : fromList))
      if (!otherLastReadRef.current) otherLastReadRef.current = fromList.other_last_read_at ?? null
    }
  }, [selectedId, conversations])

  // Escape closes the panel; focus moves in on open and back to the bubble.
  useEffect(() => {
    if (!isOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setIsOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isOpen])

  useEffect(() => {
    if (isOpen) {
      panelRef.current?.focus()
    } else if (launcherRef.current) {
      launcherRef.current.focus()
    }
  }, [isOpen])

  const openDock = () => {
    setView('list')
    setIsOpen(true)
  }

  const closeDock = () => setIsOpen(false)

  const handleSelect = (conversation) => {
    selectedIdRef.current = conversation.id
    messagesRequestRef.current += 1
    setSelectedId(conversation.id)
    setSelectedConv(conversation)
    setMessages([])
    setMessagesLoading(true)
    setDraft('')
    setSendError(null)
    lastMessageIdRef.current = null
    otherLastReadRef.current = null
    setConversations((prev) => prev.map((conv) => (
      conv.id === conversation.id ? { ...conv, unread_count: 0 } : conv
    )))
    setView('thread')
  }

  const handleBack = () => {
    selectedIdRef.current = null
    messagesRequestRef.current += 1
    setView('list')
    setSelectedId(null)
    setSelectedConv(null)
    setMessages([])
    setMessagesLoading(false)
    setDraft('')
    setSendError(null)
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

  const handleSend = async () => {
    if (!selectedConv || sendingConvRef.current === selectedConv.id) return
    const text = draft.trim()
    if (!text) return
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
      attachment: null,
      is_read: false,
    }
    setMessages((prev) => [...prev, optimistic])
    setDraft('')
    setSendingConvId(conversationId)
    try {
      await chatService.sendMessage(conversationId, { content: text })
      if (wasRejected) {
        // A retry reopens the conversation as a fresh pending request. Mirror
        // the server immediately so a second opening message is not offered.
        const count = selectedConv.rejection_count || 0
        const patch = { status: 'pending', rejection_count: count >= 3 ? 0 : count }
        setSelectedConv((prev) => (prev?.id === conversationId ? { ...prev, ...patch } : prev))
        setConversations((prev) => prev.map((conv) => (
          conv.id === conversationId ? { ...conv, ...patch } : conv
        )))
      }
      // No-op when the user has already opened another conversation.
      await fetchMessages(conversationId)
      setConversations((prev) => prev.map((conv) => (
        conv.id === conversationId
          ? { ...conv, last_message: optimistic, updated_at: optimistic.created_at }
          : conv
      )))
    } catch (error) {
      setMessages((prev) => prev.filter((msg) => msg.id !== tempId))
      if (isContactAccessError(error)) markAccessExpired()
      // Keep the failed draft/error with the conversation that was open when
      // the send started.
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
        // Only release this thread's send flag; a send started in another
        // conversation must not unlock the thread the user is reading now.
        setSendingConvId((prev) => (prev === conversationId ? null : prev))
      }
    }
  }

  const handleAccept = async () => {
    if (!selectedConv || actingRef.current) return
    const conversationId = selectedConv.id
    actingRef.current = conversationId
    setActing(true)
    setSendError(null)
    try {
      const updated = await chatService.acceptConversation(conversationId)
      setSelectedConv((prev) => (prev?.id === conversationId ? { ...prev, ...(updated || {}), status: 'active' } : prev))
      setConversations((prev) => prev.map((conv) => (
        conv.id === conversationId ? { ...conv, ...(updated || {}), status: 'active' } : conv
      )))
      await fetchMessages(conversationId)
      await refreshSelected(conversationId)
    } catch (error) {
      if (selectedIdRef.current === conversationId) {
        setSendError(error?.data?.detail || error?.message || 'Could not accept this request.')
      }
    } finally {
      if (actingRef.current === conversationId) actingRef.current = null
      if (mountedRef.current) setActing(false)
    }
  }

  const handleReject = async () => {
    if (!selectedConv || actingRef.current) return
    const conversationId = selectedConv.id
    actingRef.current = conversationId
    setActing(true)
    setSendError(null)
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
        setSendError(error?.data?.detail || error?.message || 'Could not reject this request.')
      }
    } finally {
      if (actingRef.current === conversationId) actingRef.current = null
      if (mountedRef.current) setActing(false)
    }
  }

  // Renewal reuses the shared contact-fee modal, then reloads the list/thread.
  const handleRenewAccess = useCallback(() => {
    ensureContactAccess(async () => {
      await refreshContactAccess()
      await fetchConversations({ silent: true })
      if (selectedId) await fetchMessages(selectedId)
    }, selectedId ? { conversation_id: selectedId } : undefined)
  }, [ensureContactAccess, refreshContactAccess, fetchConversations, fetchMessages, selectedId])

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

  const unreadTotal = useMemo(
    () => conversations.reduce((total, conv) => total + (conv.unread_count || 0), 0),
    [conversations],
  )

  if (!enabled) return null

  const selectedOther = selectedConv ? getOtherParty(selectedConv, currentUserEmail) : null
  const sending = selectedConv != null && sendingConvId === selectedConv.id
  // Carry the open thread into the full page instead of dropping the user on
  // the empty inbox.
  const fullChatTarget = selectedId
    ? { pathname: '/chat', state: { openConversationId: selectedId } }
    : '/chat'

  return (
    <div className="chat-dock">
      <span className="chat-dock-sr" aria-live="polite">
        {unreadTotal > 0 ? `${unreadTotal} unread chat messages` : ''}
      </span>

      {isOpen ? (
        <section
          ref={panelRef}
          className="chat-dock-panel"
          role="dialog"
          aria-label="Chats"
          tabIndex={-1}
        >
          <header className="chat-dock-head">
            <span className="chat-dock-head-title">
              <MessageCircle size={17} aria-hidden="true" />
              <h3>Chats</h3>
              {unreadTotal > 0 ? (
                <span className="chat-dock-head-badge">{unreadTotal > 99 ? '99+' : unreadTotal}</span>
              ) : null}
            </span>
            <span className="chat-dock-head-actions">
              <Link
                to={fullChatTarget}
                className="chat-dock-full-link"
                onClick={closeDock}
                title="Open the full chat page"
              >
                Open full chat
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="chat-dock-icon-btn"
                onClick={closeDock}
                aria-label="Minimize chat"
              >
                <Minus size={16} />
              </button>
            </span>
          </header>

          <div className="chat-dock-body">
            {view === 'thread' && selectedConv && selectedOther ? (
              <ChatDockThread
                conversation={selectedConv}
                other={selectedOther}
                messages={messages}
                loading={messagesLoading}
                currentUserEmail={currentUserEmail}
                draft={draft}
                onDraftChange={handleDraftChange}
                onSend={handleSend}
                sending={sending}
                sendError={sendError}
                onDismissError={() => setSendError(null)}
                onBack={handleBack}
                onAccept={handleAccept}
                onReject={handleReject}
                acting={acting}
                accessExpired={accessExpired}
                onRenewAccess={handleRenewAccess}
              />
            ) : (
              <ChatDockList
                conversations={filteredConversations}
                loading={listLoading}
                error={listError}
                search={search}
                onSearchChange={setSearch}
                onSelect={handleSelect}
                currentUserEmail={currentUserEmail}
                onRetry={() => fetchConversations()}
                accessExpired={isGatedAccount && accessExpired}
                accessError={accessError}
                onRenewAccess={handleRenewAccess}
              />
            )}
          </div>
        </section>
      ) : null}

      <button
        ref={launcherRef}
        type="button"
        className={`chat-dock-launcher${isOpen ? ' chat-dock-launcher--open' : ''}`}
        onClick={() => (isOpen ? closeDock() : openDock())}
        aria-label={isOpen ? 'Close chats' : 'Open chats'}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        <MessageCircle size={22} aria-hidden="true" />
        {unreadTotal > 0 ? (
          <span className="chat-dock-launcher-badge">
            {unreadTotal > 99 ? '99+' : unreadTotal}
          </span>
        ) : null}
      </button>

      <ContactFeeModal gate={contactGate} />
    </div>
  )
}
