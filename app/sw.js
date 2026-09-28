/* Il service worker di yG Music (registrato da src/main.ts, scope /app/).
 *
 * - Il guscio dell'app (index, script, stile, font) si tiene sul telefono:
 *   l'app si apre anche senza rete. La lista dei file la scrive Vite alla
 *   build (vite.config.ts, serviceWorker()).
 * - Un brano scaricato (src/lib/offline.svelte.ts, cache yg-music-audio) si
 *   serve dal telefono al posto di /rest/stream. L'audio di iOS chiede il
 *   file a pezzi (Range: bytes=0-1, poi il resto) e non suona una risposta
 *   intera: si risponde 206 col pezzo chiesto.
 * - Lo stesso per i prossimi brani della coda (src/lib/prefetch.ts, cache
 *   yg-music-prossimi): a fine brano il successivo parte senza la rete.
 * - Le copertine delle cose scaricate (yg-music-copertine) si servono dal
 *   telefono, cosi' senza rete le pagine scaricate hanno le loro immagini. */

const SHELL = __SHELL__
const VERSION = __VERSION__
const SHELL_CACHE = `yg-music-guscio-${VERSION}`
const AUDIO = 'yg-music-audio'
const COVERS = 'yg-music-copertine'
// the next songs of the queue, saved while the current one plays (src/lib/prefetch.ts)
const AHEAD = 'yg-music-prossimi'

self.addEventListener('install', (e) => {
	e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
	e.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k.startsWith('yg-music-guscio-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	)
})

async function fromAudio(request, id) {
	const cached =
		(await (await caches.open(AUDIO)).match(`/app/scaricati/${encodeURIComponent(id)}`)) ??
		(await (await caches.open(AHEAD)).match(`/app/prossimi/${encodeURIComponent(id)}`))
	if (!cached) return
	const range = request.headers.get('range')
	if (!range) return cached
	const blob = await cached.blob()
	const m = /bytes=(\d*)-(\d*)/.exec(range)
	const start = m && m[1] ? Number(m[1]) : 0
	const end = m && m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1
	if (start >= blob.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${blob.size}` } })
	return new Response(blob.slice(start, end + 1), {
		status: 206,
		headers: {
			'content-type': cached.headers.get('content-type') || 'audio/mpeg',
			'content-range': `bytes ${start}-${end}/${blob.size}`,
			'content-length': String(end - start + 1),
			'accept-ranges': 'bytes'
		}
	})
}

self.addEventListener('fetch', (e) => {
	const req = e.request
	if (req.method !== 'GET') return
	const url = new URL(req.url)
	if (url.origin !== location.origin) return

	if (url.pathname === '/rest/stream' || url.pathname === '/rest/stream.view') {
		const id = url.searchParams.get('id')
		e.respondWith(fromAudio(req, id).then((r) => r || fetch(req)))
		return
	}

	if (url.pathname === '/rest/getCoverArt' || url.pathname === '/rest/getCoverArt.view') {
		// le copertine delle cose scaricate stanno sul telefono; le altre no,
		// o la cache crescerebbe con ogni pagina aperta
		e.respondWith(caches.open(COVERS).then((c) => c.match(req)).then((r) => r || fetch(req)))
		return
	}

	if (req.mode === 'navigate' && url.pathname.startsWith('/app/')) {
		// prima la rete (il server controlla la sessione), senza rete il guscio
		e.respondWith(fetch(req).catch(() => caches.match('/app/')))
		return
	}

	if (url.pathname.startsWith('/app/assets/') || url.pathname.startsWith('/app/fonti/')) {
		e.respondWith(caches.match(req).then((r) => r || fetch(req)))
	}
})
