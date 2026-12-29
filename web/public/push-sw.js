/**
 * Service Worker STANDALONE e MÍNIMO para Push Notifications.
 *
 * Registrado em escopo /push-handler/ — independente do /sw.js, que guarda a
 * tela inicial. Não guarda nada e ativa em < 100ms, mesmo em 4G lento.
 */

// Ativa imediatamente sem esperar que clientes fechem
self.skipWaiting()

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  if (!event.data) return

  let payload
  try {
    payload = event.data.json()
  } catch {
    payload = { title: '💚 Nosso DinDin', body: event.data.text(), url: '/' }
  }

  const { title = '💚 Nosso DinDin', body = '', url = '/' } = payload

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
      requireInteraction: false,
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url ?? '/'

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && 'focus' in client) {
            client.navigate(url)
            return client.focus()
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(url)
        }
      })
  )
})
