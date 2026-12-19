import { useState, useEffect, useRef } from 'react'
import { Send, X, MessageSquare } from 'lucide-react'
import { messageService } from '../../../services/messageService'
import { useApp } from '../../../context/AppContext'

export default function NegotiationUI({ demand, offer, onClose }) {
  const { user } = useApp()
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [conversationId, setConversationId] = useState(null)
  const [error, setError] = useState(null)
  const listRef = useRef(null)
  const offerSellerId = offer?.seller_profile?.id ?? offer?.seller_id

  useEffect(() => {
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const convs = await messageService.listConversations({
          buyer_request: demand.id,
          page_size: 50,
        })
        const all = Array.isArray(convs?.results) ? convs.results : Array.isArray(convs) ? convs : []
        // Conversations have no offer link; match the seller behind this offer
        // so another seller's thread is never reused here.
        let conv = offerSellerId != null
          ? all.find((c) => c.seller_id === offerSellerId)
          : null
        if (!conv && offerSellerId == null) conv = all[0]
        if (!conv) {
          conv = await messageService.createConversation({
            buyer_request: demand.id,
            offer_id: offer?.id,
          })
        }
        setConversationId(conv?.id)
        const msgs = await messageService.getMessages(conv?.id, { page_size: 100 })
        setMessages(Array.isArray(msgs?.results) ? msgs.results : Array.isArray(msgs) ? msgs : [])
      } catch (err) {
        // Never fail silently: a missing payment or an ineligible offer must
        // be visible instead of an empty "start the conversation" panel.
        const data = err?.data ?? {}
        setError(
          data?.wallet
            || data?.offer_id
            || data?.detail
            || err?.message
            || 'Could not start this negotiation.',
        )
      } finally {
        setLoading(false)
      }
    })()
  }, [demand?.id, offer?.id, offerSellerId])

  const handleSend = async () => {
    if (!text.trim() || !conversationId) return
    setSending(true)
    try {
      await messageService.sendMessage(conversationId, { content: text.trim() })
      const msgs = await messageService.getMessages(conversationId, { page_size: 100 })
      setMessages(Array.isArray(msgs?.results) ? msgs.results : Array.isArray(msgs) ? msgs : [])
      setText('')
    } catch (err) {
      alert(err.message ?? 'Failed to send message')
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

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages])

  return (
    <div className="ng-panel">
      <div className="ng-header">
        <div className="ng-header-left">
          <MessageSquare size={16} />
          <span>Negotiate with seller</span>
        </div>
        <button className="ng-close-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="ng-messages" ref={listRef}>
        {loading && (
          <div className="ng-loading">Loading conversation…</div>
        )}
        {!loading && error && (
          <div className="ng-empty">
            <MessageSquare size={24} strokeWidth={1.5} color="#D1D5DB" />
            <p>{error}</p>
          </div>
        )}
        {!loading && !error && messages.length === 0 && (
          <div className="ng-empty">
            <MessageSquare size={24} strokeWidth={1.5} color="#D1D5DB" />
            <p>No messages yet. Start the conversation!</p>
          </div>
        )}
        {!loading && messages.map((msg) => {
          const isMe = msg.sender === user?.id || msg.sender_id === user?.id
          return (
            <div key={msg.id} className={`ng-msg ${isMe ? 'ng-msg--sent' : 'ng-msg--received'}`}>
              <div className="ng-msg-bubble">
                <p className="ng-msg-text">{msg.content}</p>
                <span className="ng-msg-time">
                  {msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                </span>
              </div>
            </div>
          )
        })}
      </div>

      <div className="ng-input-row">
        <input
          className="ng-input"
          placeholder="Type a message…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
        />
        <button className="ng-send-btn" onClick={handleSend} disabled={!text.trim() || sending}>
          <Send size={16} />
        </button>
      </div>
    </div>
  )
}
