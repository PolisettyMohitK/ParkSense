/* Keeps the app itself on the device, so it opens fast and also without a connection.
   Data from the server is never stored here. */
const SHELL = 'parksense-shell-1'
const FILES = 'parksense-files-1'
const LIMIT = 160

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add(new Request('/', { cache: 'reload' }))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL && key !== FILES).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

async function page(request) {
  try {
    const fresh = await fetch(request)
    if (fresh.ok) (await caches.open(SHELL)).put('/', fresh.clone())
    return fresh
  } catch (error) {
    const kept = await caches.match('/')
    if (kept) return kept
    throw error
  }
}

async function download(cache, request) {
  const fresh = await fetch(request)
  if (fresh.status === 200 && fresh.type === 'basic') {
    await cache.put(request, fresh.clone())
    const keys = await cache.keys()
    if (keys.length > LIMIT) await cache.delete(keys[0])
  }
  return fresh
}

/** Files under /assets carry a hash in their name, so a kept copy is never out of date. Pictures are shown from the kept copy and renewed for next time. */
async function file(event, hashed) {
  const cache = await caches.open(FILES)
  const kept = await cache.match(event.request)
  if (!kept) return download(cache, event.request)
  if (!hashed) event.waitUntil(download(cache, event.request).catch(() => undefined))
  return kept
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate') event.respondWith(page(request))
  else if (/^\/(assets|places|camera|icons|home)\//.test(url.pathname)) event.respondWith(file(event, url.pathname.startsWith('/assets/')))
})
