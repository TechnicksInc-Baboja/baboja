import { useEffect, useRef } from 'react'
import { notificationService } from '../services'

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)))
}

async function subscribe(registration) {
  const { public_key: publicKey } = await notificationService.pushPublicKey()
  if (!publicKey) return

  const applicationServerKey = urlBase64ToUint8Array(publicKey)
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  const sub = subscription.toJSON()

  await notificationService.subscribePush({
    endpoint: sub.endpoint,
    p256dh_key: sub.keys.p256dh,
    auth_key: sub.keys.auth,
  })
}

export default function usePushNotifications() {
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return
    }
    done.current = true

    ;(async () => {
      try {
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') return

        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        await navigator.serviceWorker.ready

        const existing = await registration.pushManager.getSubscription()
        if (existing) {
          const sub = existing.toJSON()
          if (sub.keys?.p256dh) return // already subscribed
          await existing.unsubscribe()
        }
        await subscribe(registration)
      } catch {
        // push notifications are optional
      }
    })()
  }, [])
}
