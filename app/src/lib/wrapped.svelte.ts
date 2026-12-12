import { pushOverlay } from './router.svelte.ts'
import { player } from './player.svelte.ts'
import { aheadUrl } from './subsonic.ts'

/* Wrapped, like Spotify's (owner 12/12/2026): the server builds it (src/wrapped.ts),
 * the Home shows its card in its weeks, and it opens over everything. */

export type Era = { decade: number; part: 'early' | 'mid' | 'late' }
export type Wrapped = {
	year: number
	minutes: number
	listens: number
	opened: number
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

/** Its own player for the snippets, like Spotify's: from a third of the song, never a listen
 *  (`ahead=1`). Started inside the tap that opens Wrapped, so the phone lets it play. */
const snippet = typeof Audio === 'undefined' ? undefined : new Audio()

export function playSnippet(id: string | undefined) {
	if (!snippet || !id || wrapped.song === id) return
	wrapped.song = id
	snippet.src = aheadUrl(id, { format: 'mp3', maxBitRate: 128 })
	snippet.onloadedmetadata = () => {
		if (Number.isFinite(snippet.duration)) snippet.currentTime = snippet.duration / 3
	}
	snippet.loop = true
	snippet.muted = wrapped.muted
	void snippet.play().catch(() => {})
}

export function muteSnippet(on: boolean) {
	wrapped.muted = on
	if (snippet) snippet.muted = on
}

function stopSnippet() {
	snippet?.pause()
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
	if (player.playing) player.toggle()
	playSnippet(wrapped.data.songs[0]?.id)
	pushOverlay(() => {
		wrapped.open = false
		stopSnippet()
	})
	void fetch('/app/api/wrapped/aperto', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
}
