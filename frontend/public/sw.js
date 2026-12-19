self.addEventListener('push', function (event) {
  if (!event.data) return
  try {
    const data = event.data.json()
    const title = data.title || 'Notification'
    const options = {
      body: data.body || '',
      icon: data.icon || '/favicon.svg',
      tag: 'buyerdriven-notification',
      data: { url: data.url || '/' },
    }
    event.waitUntil(self.registration.showNotification(title, options))
  } catch {
    // ignore malformed push
  }
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url === url && 'focus' in client) return client.focus()
      }
      return clients.openWindow(url)
    })
  )
})
