import { API_BASE_URL } from './api/baseConfig'
import { getAccessToken } from './api/tokenStore'

const RECONNECT_DELAY_MS = 1500

function callSocketUrl() {
  const origin = API_BASE_URL.replace(/\/api\/?$/i, '')
  const wsOrigin = origin.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
  return `${wsOrigin}/ws/calls/`
}

export function openCallSocket({ onEvent, onState, onError }) {
  let socket = null
  let reconnectTimer = null
  let closed = false

  const connect = async () => {
    try {
      const token = await getAccessToken()
      if (closed) return
      if (!token) {
        onError?.(new Error('Sign in to connect to call signaling.'))
        return
      }

      socket = new WebSocket(callSocketUrl(), ['jwt', token])
      socket.onopen = () => onState?.('connected')
      socket.onmessage = (message) => {
        try {
          const envelope = JSON.parse(message.data)
          if (typeof envelope?.event === 'string' && envelope.payload) {
            onEvent?.(envelope)
          }
        } catch (error) {
          onError?.(error)
        }
      }
      socket.onerror = () => onState?.('error')
      socket.onclose = () => {
        onState?.('disconnected')
        if (!closed) {
          reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS)
        }
      }
    } catch (error) {
      onError?.(error)
      if (!closed) reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS)
    }
  }

  connect()

  return {
    send(event, payload) {
      if (socket?.readyState !== WebSocket.OPEN) return false
      socket.send(JSON.stringify({ event, payload }))
      return true
    },
    close() {
      closed = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      socket?.close()
    },
  }
}
