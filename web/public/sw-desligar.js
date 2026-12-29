// FORA DE USO. Só para voltar atrás: publicar este conteúdo como /sw.js.
// Substitui o /sw.js para apagar a casca guardada e devolver o app ao servidor.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k)
  await self.registration.unregister()
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url)
})()))
