import { pushOverlay } from './router.svelte.ts'
import { player } from './player.svelte.ts'
import { aheadUrl, api } from './subsonic.ts'
import { go } from './router.svelte.ts'
import { library, isOwn } from './library.svelte.ts'
import { t } from './i18n.ts'

/* Wrapped, like Spotify's (owner 12/12/2026): the server builds it (src/wrapped.ts),
 * the Home shows its card in its weeks, and it opens over everything. */

export type Era = { decade: number; part: 'early' | 'mid' | 'late' }
export type Wrapped = {
	year: number
	minutes: number
	listens: number
	opened: number
	/** how long a story lasts, from the settings (`wrappedStorySeconds`) */
	storyMs?: number
	/** already opened once: the Home's "All" no longer shows the card, the "Wrapped" pill does */
	seen?: boolean
	songs: { id: string; title: string; artist: string; cover?: string; plays: number; first: string }[]
	playlist: string[]
	artists: { id: string; name: string; cover?: string; minutes: number; plays: number; fan?: { first: true } | { top: number } }[]
	album?: { id: string; name: string; artist: string; cover?: string; minutes: number }
	genres: { count: number; top: { name: string; songs: string[] }[] }
	age?: { age: number; era: Era; last?: { age: number; era: Era } }
	status: { key: 'married' | 'situationship' | 'serial' | 'single' | 'complicated' | 'steady'; figure: number }
	place: 'night' | 'commute' | 'desk' | 'kitchen' | 'dawn' | 'couch'
}

export const wrapped = $state({ data: undefined as Wrapped | undefined, building: false, open: false, song: undefined as string | undefined, muted: false })

/** The snippets, like Spotify's: from a third of the song, never a listen (`ahead=1`). One audio
 *  element per song, all made and loading when Wrapped opens (owner 12/12: "le canzoni non caricano
 *  abbastanza velocemente… le devi caricare tutte"); each is unlocked inside the opening tap, so
 *  the phone lets it play later. The server puts the same songs in its cache (src/wrapped.ts warm). */
const pool = new Map<string, HTMLAudioElement>()

/** The songs the stories play, as the server's `snippetIds`. */
export function snippetIds(w: Wrapped): string[] {
	const artist = w.artists[0]?.name.toLowerCase()
	const own = artist ? w.songs.find((x) => x.artist.toLowerCase().includes(artist))?.id : undefined
	return [...new Set([...w.songs.slice(0, 5).map((x) => x.id), ...w.genres.top.flatMap((g) => g.songs), ...(own ? [own] : [])])]
}

function element(id: string): HTMLAudioElement {
	let a = pool.get(id)
	if (!a) {
		a = new Audio()
		a.preload = 'auto'
		a.loop = true
		a.addEventListener('loadedmetadata', () => {
			if (Number.isFinite(a!.duration) && a!.currentTime < 1) a!.currentTime = a!.duration / 3
		}, { once: true })
		a.src = aheadUrl(id, { format: 'mp3', maxBitRate: 128 })
		pool.set(id, a)
	}
	return a
}

export function playSnippet(id: string | undefined) {
	if (typeof Audio === 'undefined' || !id || wrapped.song === id) return
	wrapped.song = id
	for (const [k, a] of pool) if (k !== id) a.pause()
	const a = element(id)
	a.muted = wrapped.muted
	void a.play().catch(() => {})
}

export function muteSnippet(on: boolean) {
	wrapped.muted = on
	for (const a of pool.values()) a.muted = on
}

function stopSnippet() {
	for (const a of pool.values()) (a.pause(), a.removeAttribute('src'), a.load())
	pool.clear()
	wrapped.song = undefined
}

let asked = false

/** Asked once by the Home: 404 = no Wrapped now; 202 = being built, asked again. */
export async function loadWrapped(tries = 30): Promise<void> {
	if (asked && tries === 30) return
	asked = true
	const res = await fetch('/app/api/wrapped', { credentials: 'same-origin' }).catch(() => undefined)
	if (res?.status === 202 && tries > 0) {
		wrapped.building = true
		await new Promise((ok) => setTimeout(ok, 4000))
		return loadWrapped(tries - 1)
	}
	wrapped.building = false
	if (res?.ok) wrapped.data = (await res.json()) as Wrapped
}

export function openWrapped() {
	if (!wrapped.data) return
	wrapped.open = true
	wrapped.data.seen = true
	if (player.playing) player.toggle()
	const ids = snippetIds(wrapped.data)
	playSnippet(ids[0])
	// the others start loading now and are unlocked by this same tap
	for (const id of ids.slice(1)) {
		const a = element(id)
		void a.play().catch(() => {})
		a.pause()
	}
	pushOverlay(() => {
		wrapped.open = false
		stopSnippet()
	})
	void fetch('/app/api/wrapped/aperto', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
}

/** "Your Top Songs <year>": the playlist made from Wrapped, made now if it is not there yet; its id. */
export async function ensureTopSongs(): Promise<string | undefined> {
	const w = wrapped.data
	if (!w) return undefined
	const name = t('I tuoi brani top {0}', w.year)
	const have = library.playlists.find((p) => isOwn(p) && p.name === name)
	if (have) return have.id
	const r = await api<{ playlist: { id: string } }>('createPlaylist', { name, songId: w.playlist })
	await library.refreshPlaylists()
	return r.playlist.id
}

export async function topSongs() {
	const id = await ensureTopSongs().catch(() => undefined)
	if (id) go({ name: 'playlist', id })
}
