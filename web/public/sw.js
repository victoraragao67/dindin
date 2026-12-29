// Casca do assistente: abre do aparelho, atualiza por trás.
// Guarda só a página `/` (sem dado pessoal) e os arquivos estáticos dela.
// Nunca guarda Supabase nem /api. Avisos ficam no push-sw.js, em escopo próprio.
const CASCA = 'dindin-casca-v1'
const ehEstatico = (u) => u.pathname.startsWith('/_next/static/')
// Só neste cache: caches.match() procuraria também nos do app antigo
const daCasca = async (req, opcoes) => (await caches.open(CASCA)).match(req, { ignoreVary: true, ...opcoes })

// A conversa em forma de dados, que o Next pede ao trocar de tela sem recarregar.
// Se for de outra versão do app, o próprio Next recarrega e cai na casca.
const DADOS = '/_casca.rsc'

// Só troca a casca depois que TODOS os arquivos dela estiverem guardados.
async function atualizarCasca() {
  const res = await fetch('/', { cache: 'no-store', credentials: 'omit' })
  if (!res.ok || res.redirected) return
  const html = await res.clone().text()
  // Pega "/_next/static/…" e as citadas só no payload ("static/chunks/…")
  const urls = [...new Set([...html.matchAll(/(?:\/_next\/)?(static\/(?:chunks|css|media)\/[^"'\\\s]+)/g)].map((m) => '/_next/' + m[1]))]
  const cache = await caches.open(CASCA)
  await Promise.all(urls.map(async (u) => { if (!(await cache.match(u))) await cache.add(u) }))
  await cache.put('/', res)
  const dados = await fetch('/', { cache: 'no-store', credentials: 'omit', headers: { RSC: '1' } }).catch(() => null)
  if (dados?.ok && !dados.redirected && dados.headers.get('content-type')?.startsWith('text/x-component')) await cache.put(DADOS, dados)
  const manter = new Set(urls)
  for (const k of await cache.keys()) {
    const p = new URL(k.url).pathname
    if (ehEstatico(new URL(k.url)) && !manter.has(p)) await cache.delete(k)
  }
}

// O app antigo (next-pwa) deixou caches com a Home e respostas do Supabase
async function apagarCachesAntigos() {
  for (const k of await caches.keys()) if (k !== CASCA) await caches.delete(k)
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(atualizarCasca()) })
self.addEventListener('activate', (e) => e.waitUntil(apagarCachesAntigos().then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (e.request.mode === 'navigate' && u.pathname === '/') {
    const nova = atualizarCasca().catch(() => {})
    e.waitUntil(nova)
    e.respondWith(daCasca('/', { ignoreSearch: true }).then((r) => r || fetch(e.request)))
  } else if (u.pathname === '/' && e.request.headers.get('RSC') === '1') {
    // Voltar para a conversa não espera a rede
    e.respondWith(daCasca(DADOS).then((r) => r || fetch(e.request)))
  } else if (ehEstatico(u)) {
    e.respondWith(daCasca(e.request).then((r) => r || fetch(e.request)))
  }
})
