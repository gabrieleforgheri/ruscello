import type { Album } from './subsonic.ts'

/* "What's New", like Spotify's bell (server: /app/api/novita, followed artists' recent
 * releases). The dot shows while there is a release newer than the last time the page was
 * opened on this device. */
const SEEN = 'yg-music:novita-viste'
export const news = $state<{ albums: Album[]; loaded: boolean; seen: string }>({ albums: [], loaded: false, seen: read() })

function read() {
	try {
		return localStorage.getItem(SEEN) ?? ''
	} catch {
		return ''
	}
}
const dateOf = (a: Album) => (a.releaseDate ? `${a.releaseDate.year}-${String(a.releaseDate.month).padStart(2, '0')}-${String(a.releaseDate.day).padStart(2, '0')}` : '')

export async function loadNews() {
	try {
		const r = await fetch('/app/api/novita', { credentials: 'same-origin' })
		if (r.ok) news.albums = await r.json()
	} catch {}
	news.loaded = true
}

export const hasNews = () => news.albums.some((a) => dateOf(a) > news.seen)

export function markSeen() {
	news.seen = news.albums.map(dateOf).sort().at(-1) ?? news.seen
	try {
		localStorage.setItem(SEEN, news.seen)
	} catch {}
}

setTimeout(loadNews, 4000)
