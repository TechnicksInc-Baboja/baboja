import { useState, useEffect, useRef, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { MessageSquare, Send, Paperclip, ArrowLeft, Inbox, FileText, X, Video, Headphones, RefreshCw } from 'lucide-react'
import { messageService } from '../../services'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'
import { useApp } from '../../context/AppContext'

function formatTime(dateStr) {
  if (!dateStr) return ''
  return new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function formatRelativeTime(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  const diffMs = now - d
  const diffMins = Math.floor(diffMs / 60000)
  if (diffMins < 1) return 'Now'
  if (diffMins < 60) return `${diffMins}m`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d`
  const year = d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year })
}

function getDayLabel(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diffDays = Math.round((today - target) / 86400000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })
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
  // placeholder instead of silently showing the wrong person.
  if (!viewerIsBuyer && !viewerIsSeller) {
    return { email: null, name: '—', avatar: null, color: '#64748B' }
  }
  if (viewerIsBuyer) {
    return { email: conv.seller, name: conv.seller_name || conv.seller || '—', avatar: conv.seller_avatar ?? null, color: nameToColor(conv.seller) }
  }
  return { email: conv.buyer, name: conv.buyer_name || conv.buyer || '—', avatar: conv.buyer_avatar ?? null, color: nameToColor(conv.buyer) }
}

function conversationPreview(conv) {
  const message = conv?.last_message
  if (String(message?.content || '').trim()) return message.content
  if (message?.attachment) return 'Sent an attachment'
  if (conv?.status === 'pending') return 'Message request'
  return 'No messages yet'
}

function extractArray(data) {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}

function getAttachmentType(url) {
  if (!url) return null
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico'].includes(ext)) return 'image'
  if (['mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'wma'].includes(ext)) return 'audio'
  return 'file'
}

function AttachmentRenderer({ url }) {
  const type = getAttachmentType(url)
  if (type === 'image') {
    return <div className="msg-bubble-attachment"><img src={url} alt="attachment" onClick={() => window.open(url, '_blank')} /></div>
  }
  if (type === 'video') {
    return <div className="msg-bubble-attachment"><video src={url} controls preload="metadata" /></div>
  }
  if (type === 'audio') {
    return <div className="msg-bubble-attachment"><audio src={url} controls preload="metadata" /></div>
  }
  return (
    <div className="msg-bubble-attachment">
      <a href={url} target="_blank" rel="noopener noreferrer" className="msg-bubble-file-link">
        <FileText size={16} /> <span>Download attachment</span>
      </a>
    </div>
  )
}

function MessageBubble({ msg, isSent, blurred, demandCard, demandImage, demandTitle }) {
  const [imgFailed, setImgFailed] = useState(false)
  return (
    <div className={`msg-bubble ${isSent ? 'msg-bubble--sent' : 'msg-bubble--received'}${blurred ? ' msg-bubble--blurred' : ''}${demandCard ? ' msg-bubble--rich' : ''}`}>
      {demandCard && (
        <div className="msg-bubble-demand">
          <div className="msg-bubble-demand-img">
            {demandImage && !imgFailed ? <img src={demandImage} alt={demandTitle || ''} onError={() => setImgFailed(true)} /> : <Inbox size={20} />}
          </div>
          <div className="msg-bubble-demand-title">{demandTitle}</div>
        </div>
      )}
      {msg.attachment && <AttachmentRenderer url={msg.attachment} />}
      {msg.content && <div className="msg-bubble-text">{msg.content}</div>}
      <div className="msg-bubble-time">{formatTime(msg.created_at)}</div>
    </div>
  )
}

export default function MessagesPage() {
  const location = useLocation()
  const nav = useNavigate()
  const { user } = useApp()
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const fileInputRef = useRef(null)
  const [avatarErrors, setAvatarErrors] = useState({})
  const handleAvatarError = useCallback((key) => {
    setAvatarErrors((prev) => ({ ...prev, [key]: true }))
  }, [])
  const [selectedFile, setSelectedFile] = useState(null)
  const [filePreviewUrl, setFilePreviewUrl] = useState(null)

  const currentUserEmail = user?.email ?? ''

  const [conversations, setConversations] = useState([])
  const [selectedConv, setSelectedConv] = useState(null)
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalConvCount, setTotalConvCount] = useState(0)
  const [totalConvPages, setTotalConvPages] = useState(0)
  const [convError, setConvError] = useState(null)
  const [messagesError, setMessagesError] = useState(null)
  const [sendError, setSendError] = useState(null)
  const [actingOn, setActingOn] = useState(null)
  const [actionError, setActionError] = useState(null)
  const isMounted = useRef(true)
  // One conversation auto-create per routed buyer request, even across
  // StrictMode double-effects or later re-runs of the same effect.
  const createdRequestRef = useRef(null)

  useEffect(() => {
    isMounted.current = true
    return () => { isMounted.current = false }
  }, [])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)')
    const handler = (e) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    })
  }, [])

  const fetchConversations = useCallback(async (page = 1) => {
    setLoading(true); setConvError(null)
    try {
      const res = await messageService.listConversations({ page, page_size: PAGE_SIZE })
      const items = extractArray(res)
      if (!isMounted.current) return
      setConversations(items)
      if (!Array.isArray(res)) {
        setTotalConvCount(res.count ?? items.length)
        setTotalConvPages(Math.ceil((res.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalConvCount(items.length)
        setTotalConvPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      if (!isMounted.current) return
      setConversations([])
      setTotalConvCount(0)
      setTotalConvPages(0)
      setConvError(err?.data?.detail || err?.message || 'Could not load your conversations. Please try again.')
    } finally {
      if (isMounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => { fetchConversations(currentPage) }, [currentPage, fetchConversations])

  const handleConversationPageChange = (page) => {
    setCurrentPage(page)
    setSelectedConv(null)
  }

  useEffect(() => {
    if (!currentUserEmail) return
    if (loading) return
    const buyerRequestId = location.state?.buyerRequestId
    if (!buyerRequestId) return
    // Refs guard the create call: StrictMode invokes effects twice before
    // state commits, and any other re-run must not POST a second conversation.
    if (createdRequestRef.current === buyerRequestId) return
    createdRequestRef.current = buyerRequestId
    const existing = conversations.find((c) => c.buyer_request === buyerRequestId)
    if (existing) {
      setSelectedConv(existing)
      nav(location.pathname, { replace: true })
      return
    }
    const demandTitle = location.state?.demandTitle ?? ''
    messageService.createConversation({ buyer_request: buyerRequestId })
      .then(async (newConv) => {
        setConversations((prev) => [newConv, ...prev])
        setSelectedConv(newConv)
        if (demandTitle) {
          try {
            await messageService.sendMessage(newConv.id, { content: `I am interested in your demand for "${demandTitle}".` })
            const msgs = await messageService.getMessages(newConv.id)
            setMessages(extractArray(msgs))
          } catch {}
        }
        nav(location.pathname, { replace: true })
      })
      .catch((err) => {
        const walletErr = err?.data?.wallet ?? err?.data?.detail ?? ''
        if (walletErr) {
          alert(walletErr)
        } else {
          console.warn('Failed to create conversation:', err.message)
        }
        nav(location.pathname, { replace: true })
      })
  }, [location.state, conversations, currentUserEmail, location.pathname, loading, nav])

  // Deep links from the order screen carry an order id, not a conversation id.
  // Resolve it against the loaded page first, then ask the API (filtered by
  // order) so the thread opens even when it is on another inbox page.
  const handledDeepLinkRef = useRef(null)

  useEffect(() => {
    if (!currentUserEmail) return
    if (loading) return

    const orderId = location.state?.orderId
    const convId = location.state?.openConversationId
    if (!orderId && !convId) return

    const deepLinkKey = orderId ? `order:${orderId}` : `conversation:${convId}`
    if (handledDeepLinkRef.current === deepLinkKey) return
    handledDeepLinkRef.current = deepLinkKey

    let cancelled = false

    const openConversation = (conv) => {
      if (cancelled || !conv) return
      setConversations((prev) => (
        prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]
      ))
      setSelectedConv(conv)
      nav(location.pathname, { replace: true })
    }

    const resolveConversation = async () => {
      const existing = conversations.find((c) =>
        orderId ? c.order === orderId : c.id === convId
      )
      if (existing) {
        openConversation(existing)
        return
      }
      try {
        if (orderId) {
          const res = await messageService.listConversations({ order: orderId, page_size: PAGE_SIZE })
          openConversation(extractArray(res)[0])
        } else {
          const conv = await messageService.getConversation(convId)
          openConversation(conv)
        }
      } catch (err) {
        console.warn('Failed to resolve message deep link:', err?.message)
        if (!cancelled) nav(location.pathname, { replace: true })
      }
    }

    resolveConversation()
    return () => { cancelled = true }
  }, [location.state, conversations, currentUserEmail, location.pathname, loading, nav])

  const fetchMessages = useCallback(async (convId) => {
    setMessagesLoading(true)
    setMessagesError(null)
    try {
      const data = await messageService.getMessages(convId)
      if (!isMounted.current) return
      setMessages(extractArray(data))
    } catch (err) {
      if (!isMounted.current) return
      setMessages([])
      setMessagesError(err?.data?.detail || err?.message || 'Could not load this conversation. Please try again.')
    } finally {
      if (isMounted.current) {
        setMessagesLoading(false)
        scrollToBottom()
      }
    }
  }, [scrollToBottom])

  const pollInFlight = useRef(false)
  const pollMessages = useCallback(async (convId) => {
    if (pollInFlight.current) return
    pollInFlight.current = true
    try {
      const data = await messageService.getMessages(convId)
      if (!isMounted.current) return
      setMessages(extractArray(data))
    } catch { /* keep current messages on poll failure */ } finally {
      pollInFlight.current = false
    }
  }, [])

  useEffect(() => {
    const convId = selectedConv?.id
    if (!convId) return
    fetchMessages(convId)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') pollMessages(convId)
    }, 5000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') pollMessages(convId)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [selectedConv?.id, fetchMessages, pollMessages])

  useEffect(() => { scrollToBottom() }, [messages, scrollToBottom])

  useEffect(() => { setActionError(null); setSendError(null) }, [selectedConv?.id])

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      alert('File size must not exceed 2MB.')
      e.target.value = ''
      return
    }
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl)
    setSelectedFile(file)
    setFilePreviewUrl(URL.createObjectURL(file))
    e.target.value = ''
  }

  const removeFile = () => {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl)
    setSelectedFile(null)
    setFilePreviewUrl(null)
  }

  const handleSend = async () => {
    if (!inputRef.current || sending || !selectedConv) return
    const text = inputRef.current.value.trim()
    if (!text && !selectedFile) return
    setSendError(null)
    const tempId = -Date.now()
    const tempMsg = {
      id: tempId,
      conversation: selectedConv.id,
      sender: currentUserEmail,
      content: text,
      created_at: new Date().toISOString(),
      attachment: selectedFile ? filePreviewUrl : null,
    }
    setMessages((prev) => [...prev, tempMsg])
    setConversations((prev) =>
      prev.map((c) =>
        c.id === selectedConv.id
          ? { ...c, last_message: { id: tempId, conversation: selectedConv.id, sender: currentUserEmail, content: text, created_at: tempMsg.created_at }, updated_at: tempMsg.created_at }
          : c
      )
    )
    inputRef.current.value = ''
    setSending(true)
    try {
      if (selectedFile) {
        const fd = new FormData()
        fd.append('content', text)
        fd.append('attachment', selectedFile)
        await messageService.sendMessageWithAttachment(selectedConv.id, fd)
        removeFile()
      } else {
        await messageService.sendMessage(selectedConv.id, { content: text })
      }
      // A retry message reopens a rejected conversation as pending on the
      // backend; mirror that locally so the composer switches to the
      // "waiting for the buyer" state instead of allowing a second send.
      if (selectedConv.status === 'rejected') {
        setSelectedConv((prev) => prev ? { ...prev, status: 'pending' } : null)
      }
    } catch {
      // Remove the optimistic message so the user knows it wasn't sent
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setSendError('Message failed to send. Please try again.')
      // Restore the typed text so the user doesn't lose it
      if (inputRef.current) inputRef.current.value = text
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleAccept = async () => {
    if (!selectedConv || actingOn) return
    setActingOn(selectedConv.id)
    setActionError(null)
    try {
      await messageService.acceptConversation(selectedConv.id)
      await fetchConversations(currentPage)
      setSelectedConv((prev) => prev ? { ...prev, status: 'active' } : null)
      await fetchMessages(selectedConv.id)
    } catch (e) {
      setActionError(e?.data?.detail || e?.message || 'Could not accept this request. Please try again.')
    } finally {
      setActingOn(null)
    }
  }

  const handleReject = async () => {
    if (!selectedConv || actingOn) return
    setActingOn(selectedConv.id)
    setActionError(null)
    try {
      await messageService.rejectConversation(selectedConv.id)
      await fetchConversations(currentPage)
      setSelectedConv((prev) => prev ? { ...prev, status: 'rejected', rejection_count: (prev.rejection_count || 0) + 1, rejected_at: new Date().toISOString() } : null)
      await fetchMessages(selectedConv.id)
    } catch (e) {
      setActionError(e?.data?.detail || e?.message || 'Could not reject this request. Please try again.')
    } finally {
      setActingOn(null)
    }
  }

  const groupedMessages = []
  if (Array.isArray(messages)) {
    let lastDay = null
    for (const msg of messages) {
      const day = getDayLabel(msg.created_at)
      if (day !== lastDay) {
        groupedMessages.push({ type: 'divider', label: day })
        lastDay = day
      }
      groupedMessages.push({ type: 'message', ...msg })
    }
  }

  function getRejectionRemaining(rejectedAt) {
    if (!rejectedAt) return 0
    const elapsed = Date.now() - new Date(rejectedAt).getTime()
    return Math.max(0, 86400000 - elapsed)
  }

  function formatRemaining(ms) {
    if (ms <= 0) return ''
    const hours = Math.floor(ms / 3600000)
    const mins = Math.floor((ms % 3600000) / 60000)
    if (hours > 0) return `${hours}h ${mins}m remaining`
    return `${mins}m remaining`
  }

  const hasSellerSent = selectedConv && Array.isArray(messages) && messages.some(
    (m) => m.sender === currentUserEmail
      && (!selectedConv.rejected_at || new Date(m.created_at) > new Date(selectedConv.rejected_at)),
  )
  const isSeller = selectedConv?.seller === currentUserEmail
  const rejectionRemaining = selectedConv ? getRejectionRemaining(selectedConv.rejected_at) : 0
  const rejectionCount = selectedConv?.rejection_count ?? 0
  const remainingAttempts = Math.max(0, 3 - rejectionCount)
  // The 24h block only applies to a seller who has used all three attempts.
  // Any earlier rejection still lets the seller retry with a fresh message.
  const isRejectedBlocked = isSeller && rejectionCount >= 3 && rejectionRemaining > 0
  // Sellers may write while the conversation is pending (their opening message
  // is what creates the request) and again after a rejection. While messages
  // are still loading we cannot tell whether the opening message was sent yet.
  const canSend = Boolean(selectedConv) && !messagesLoading && (
    selectedConv.status === 'active'
    || (isSeller && selectedConv.status === 'pending' && !hasSellerSent)
    || (isSeller && selectedConv.status === 'rejected' && !isRejectedBlocked)
  )
  const viewClass = isMobile ? (selectedConv ? 'msg-page--chat' : 'msg-page--list') : ''

  const composer = canSend ? (
    <div className="msg-input-bar">
      {sendError && (
        <div className="br-alert br-alert--error" style={{ margin: '0 0 6px', fontSize: 12 }}>
          {sendError}
          <button className="br-alert-close" onClick={() => setSendError(null)} style={{ marginLeft: 'auto' }}>×</button>
        </div>
      )}
      {selectedFile && (
        <div className="msg-attachment-preview">
          <div className="msg-attachment-preview-info">
            {filePreviewUrl && selectedFile?.type?.startsWith('image/') ? (
              <img src={filePreviewUrl} alt="preview" className="msg-attachment-preview-img" />
            ) : selectedFile?.type?.startsWith('video/') ? (
              <Video size={20} />
            ) : selectedFile?.type?.startsWith('audio/') ? (
              <Headphones size={20} />
            ) : (
              <FileText size={20} />
            )}
            <span className="msg-attachment-preview-name">{selectedFile?.name}</span>
          </div>
          <button type="button" className="msg-attachment-preview-remove" onClick={removeFile} title="Remove"><X size={14} /></button>
        </div>
      )}
      <div className="msg-input-row">
        <textarea
          ref={inputRef}
          className="msg-input-field"
          placeholder={selectedFile ? 'Add a caption…' : 'Type a message…'}
          rows={1}
          onKeyDown={handleKeyDown}
        />
        <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*" onChange={handleFileSelect} style={{ display: 'none' }} />
        <button type="button" className="msg-attach-btn" title="Attach file" onClick={() => fileInputRef.current?.click()}>
          <Paperclip size={18} />
        </button>
        <button type="button"
          className={`msg-send-btn${sending ? ' msg-send-btn--disabled' : ''}`}
          disabled={sending}
          onClick={handleSend}
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  ) : null

  return (
    <div className={`msg-page ${viewClass}`}>
      <div className="msg-sidebar">
        <div className="msg-sidebar-header">
          <h2>Messages</h2>
        </div>
        {loading ? (
          <div className="br-loading"><div className="br-spinner" /><span>Loading conversations…</span></div>
        ) : convError ? (
          <div className="br-error" style={{ padding: 20 }}>
            <p>{convError}</p>
            <button className="br-retry-btn" onClick={() => fetchConversations(currentPage)}><RefreshCw size={14} /> Retry</button>
          </div>
        ) : conversations.length === 0 ? (
          <div className="msg-empty">
            <MessageSquare size={40} />
            <h3>No conversations yet</h3>
            <p>Your messages with buyers and sellers will appear here after an offer is accepted.</p>
          </div>
        ) : (
          <>
            <div className="msg-list">
              {conversations.map((conv) => {
              const isActive = selectedConv?.id === conv.id
              const other = getOtherParty(conv, currentUserEmail)
              const avKey = `card-${conv.id}`
              const showAv = other.avatar && !avatarErrors[avKey]
              return (
                <div
                  key={conv.id}
                  className={`msg-card${isActive ? ' msg-card--active' : ''}`}
                  onClick={() => setSelectedConv(conv)}
                >
                  <div className="msg-card-avatar" style={{ background: showAv ? 'transparent' : other.color }}>
                    {showAv ? <img src={other.avatar} alt="" className="msg-avatar-img" onError={() => handleAvatarError(avKey)} /> : other.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="msg-card-info">
                    <div className="msg-card-top">
                      <span className="msg-card-name">{other.name}</span>
                      <span className="msg-card-time">{conv.last_message ? formatRelativeTime(conv.last_message.created_at) : ''}</span>
                    </div>
                    <span className="msg-card-preview">{conversationPreview(conv)}</span>
                    {conv.order && <span className="msg-card-order">Order #{conv.order}</span>}
                  </div>
                </div>
              )
            })}
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalConvPages}
              totalCount={totalConvCount}
              pageSize={PAGE_SIZE}
              loading={loading}
              onPageChange={handleConversationPageChange}
            />
          </>
        )}
      </div>

      {selectedConv ? (
        <div className="msg-main">
          <div className="msg-chat">
            <div className="msg-header">
              <button className="msg-header-back" onClick={() => setSelectedConv(null)}>
                <ArrowLeft size={18} />
              </button>
              {(() => { const hOther = getOtherParty(selectedConv, currentUserEmail); const hKey = `header-${selectedConv.id}`; const hShowAv = hOther.avatar && !avatarErrors[hKey]; return (
                <div className="msg-header-avatar" style={{ background: hShowAv ? 'transparent' : hOther.color }}>
                  {hShowAv ? <img src={hOther.avatar} alt="" className="msg-avatar-img" onError={() => handleAvatarError(hKey)} /> : hOther.name.charAt(0).toUpperCase()}
                </div>
              )})()}
              <div className="msg-header-info">
                <div className="msg-header-name">{getOtherParty(selectedConv, currentUserEmail).name}</div>
                <div className="msg-header-status">
                  {selectedConv.order ? `Order #${selectedConv.order}` : `Conversation #${selectedConv.id}`}
                  {selectedConv.status === 'pending' && <span className="msg-status-pending"> · Pending</span>}
                </div>
              </div>
            </div>

            {/* Demand preview card for PENDING conversations */}
            {(() => {
              const dTitle = selectedConv.buyer_request_title || location.state?.demandTitle
              const dImage = selectedConv.buyer_request_image || location.state?.demandImage
              return (selectedConv.status === 'pending' || selectedConv.status === 'rejected') && dTitle ? (
                <div className="msg-demand-card">
                  <div className="msg-demand-card-image">
                    {dImage && !avatarErrors[`demand-${selectedConv.id}`] ? (
                      <img src={dImage} alt={dTitle} onError={() => handleAvatarError(`demand-${selectedConv.id}`)} />
                    ) : (
                      <Inbox size={28} />
                    )}
                  </div>
                  <div className="msg-demand-card-info">
                    <div className="msg-demand-card-title">{dTitle}</div>
                    <div className="msg-demand-card-label">Buyer Request</div>
                  </div>
                </div>
              ) : null
            })()}

            <div className="msg-messages">
              {messagesLoading && messages.length === 0 ? (
                <div className="br-loading"><div className="br-spinner" /><span>Loading messages…</span></div>
              ) : messagesError ? (
                <div className="br-error" style={{ padding: 20 }}>
                  <p>{messagesError}</p>
                  <button className="br-retry-btn" onClick={() => fetchMessages(selectedConv.id)}><RefreshCw size={14} /> Retry</button>
                </div>
              ) : groupedMessages.length === 0 ? (
                <div className="msg-empty">
                  <h3>No messages yet</h3>
                  <p>Send a message to start the conversation.</p>
                </div>
              ) : (
                groupedMessages.map((item) =>
                  item.type === 'divider' ? (
                    <div key={item.label} className="msg-day-divider">{item.label}</div>
                  ) : (
                    <MessageBubble key={item.id} msg={item} isSent={item.sender === currentUserEmail} blurred={selectedConv?.status === 'pending' && selectedConv.buyer === currentUserEmail && item.sender !== currentUserEmail} demandCard={messages[0]?.id === item.id && (!!selectedConv?.buyer_request_image || !!location.state?.demandImage)} demandImage={selectedConv?.buyer_request_image || location.state?.demandImage} demandTitle={selectedConv?.buyer_request_title || location.state?.demandTitle} />
                  )
                )
              )}

              {/* Blur overlay for buyer in PENDING */}
              {selectedConv.status === 'pending' && selectedConv.buyer === currentUserEmail && (
                <div className="msg-blur-overlay">
                  <div className="msg-blur-overlay-inner">
                    <h3>Message Request</h3>
                    <p>A seller is interested in your request. Accept to read their message and start chatting.</p>
                    {actionError && (
                      <div className="br-alert br-alert--error" style={{ margin: '10px 0', fontSize: 12 }}>
                        {actionError}
                      </div>
                    )}
                    <div className="msg-blur-actions">
                      <button className="msg-blur-accept" onClick={handleAccept} disabled={Boolean(actingOn)}>
                        {actingOn ? 'Please wait…' : 'Accept'}
                      </button>
                      <button className="msg-blur-reject" onClick={handleReject} disabled={Boolean(actingOn)}>
                        {actingOn ? 'Please wait…' : 'Reject'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {isRejectedBlocked ? (
              <div className="msg-rejected-banner">You have been blocked for 24h after 3 rejections — {formatRemaining(rejectionRemaining)}</div>
            ) : selectedConv.status === 'rejected' && isSeller ? (
              <>
                <div className="msg-rejected-banner">
                  {remainingAttempts > 0
                    ? `Request rejected — ${remainingAttempts} of 3 attempts remaining. You can try again.`
                    : 'Conversation was rejected. You can try again.'}
                </div>
                {composer}
              </>
            ) : canSend ? (
              composer
            ) : selectedConv.status === 'pending' && selectedConv.buyer === currentUserEmail ? (
              <div className="msg-rejected-banner msg-rejected-banner--info">
                {actionError && (
                  <div className="br-alert br-alert--error" style={{ margin: '0 0 8px', fontSize: 12 }}>
                    {actionError}
                  </div>
                )}
                <div className="msg-blur-actions">
                  <button className="msg-blur-accept" onClick={handleAccept} disabled={Boolean(actingOn)}>
                    {actingOn ? 'Please wait…' : 'Accept'}
                  </button>
                  <button className="msg-blur-reject" onClick={handleReject} disabled={Boolean(actingOn)}>
                    {actingOn ? 'Please wait…' : 'Reject'}
                  </button>
                </div>
              </div>
            ) : selectedConv.status === 'pending' && selectedConv.seller === currentUserEmail && hasSellerSent ? (
              <div className="msg-rejected-banner">Request sent — waiting for the buyer to accept.</div>
            ) : selectedConv.status === 'pending' ? (
              <div className="msg-rejected-banner">
                {messagesLoading ? 'Loading conversation…' : 'Send a message to start the conversation request.'}
              </div>
            ) : selectedConv.status === 'rejected' && selectedConv.buyer === currentUserEmail ? (
              <div className="msg-rejected-banner">You rejected this request.</div>
            ) : (
              <div className="msg-rejected-banner">Conversation is not active.</div>
            )}
          </div>
        </div>
      ) : (
        <div className="msg-main">
          <div className="msg-empty">
            <MessageSquare size={48} />
            <h3>Select a conversation</h3>
            <p>Choose a conversation from the list to start chatting.</p>
          </div>
        </div>
      )}
    </div>
  )
}
