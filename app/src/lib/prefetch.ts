import { aheadUrl, isAudio, type Song } from './subsonic.ts'
import { qualityParams, streamQuality } from './settings.svelte.ts'
import { downloads } from './offline.svelte.ts'

/* The next songs of the queue, saved on the phone while the current one plays
 * (Settings > Songs ahead). With a single <audio> the next song starts only at
 * "ended" (yg-music-pitfalls.md): from here the service worker (sw.js) serves
 * it at once, instead of a round trip to the server, and the gap between songs
 * that run into each other shrinks to the decoder's start. Only the playing
 * song and the wanted ones stay in the cache. */
export const AHEAD = 'yg-music-prossimi'
export const aheadKey = (id: string) => `/app/prossimi/${encodeURIComponent(id)}`

let run: AbortController | undefined

/** Stops the songs-ahead download now: after a skip it would take the phone's bandwidth from the
 *  song that has to start, and the song it was saving streams from the server anyway. */
export const stopPrefetch = () => run?.abort()

/** How many next songs the server gets ready (Settings > Cache > Audio, `warmAhead`, via /app/api/io). */
export const warmth = { ahead: 3 }
const warmed = new Set<string>()

/** Skipping fast, owner 15/12/2026: a song the server has not fetched yet waits 0.3–1.5 s for
 *  the catalogue before its first byte. Asking the server for 2 bytes of each next song makes it
 *  fetch the whole file into its cache, so a skip finds it there; it costs the phone nothing.
 *  `ahead=1`: never a listen. */
export function warm(next: Song[]) {
	if (!navigator.onLine) return
	const quality = qualityParams(streamQuality())
	// ponytail: a song the server's cache has dropped since is not asked again; a time per url if that ever matters
	if (warmed.size > 500) warmed.clear()
	for (const s of next.slice(0, warmth.ahead)) {
		const url = aheadUrl(s.id, quality)
		if (warmed.has(url) || downloads.ids.has(s.id)) continue
		warmed.add(url)
		fetch(url, { credentials: 'same-origin', headers: { range: 'bytes=0-1' } })
			.then((r) => r.body?.cancel())
			.catch(() => warmed.delete(url))
	}
}

/** Keeps `current` and saves `next` (in order, one at a time); a new call stops the previous one. */
export async function prefetch(current: string | undefined, next: Song[]) {
	run?.abort()
	const ctl = (run = new AbortController())
	const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
	try {
		const cache = await caches.open(AHEAD)
		const keep = new Set([current, ...next.map((s) => s.id)].filter((id): id is string => !!id).map(aheadKey))
		for (const req of await cache.keys()) if (!keep.has(new URL(req.url).pathname)) await cache.delete(req)
		if (!navigator.onLine || saveData) return
		for (const s of next) {
			if (ctl.signal.aborted) return
			if (downloads.ids.has(s.id) || (await cache.match(aheadKey(s.id)))) continue
			const res = await fetch(aheadUrl(s.id, qualityParams(streamQuality())), { credentials: 'same-origin', signal: ctl.signal })
			if (!isAudio(res)) continue
			const blob = await res.blob()
			if (ctl.signal.aborted) return
			await cache.put(aheadKey(s.id), new Response(blob, { headers: { 'content-type': res.headers.get('content-type') ?? 'audio/mpeg', 'content-length': String(blob.size) } }))
		}
	} catch {
		// stopped, or no Cache Storage: the song streams as before
	}
}

/** "Sign out" links: the songs ahead are this user's queue, gone before leaving. */
export async function signOut(e: Event) {
	e.preventDefault()
	await caches?.delete(AHEAD).catch(() => {})
	location.href = '/auth/logout'
}
