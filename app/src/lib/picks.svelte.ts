import { player } from './player.svelte.ts'
import type { Song } from './subsonic.ts'

/* I consigli dello Smart Shuffle dentro una pagina (playlist, brani che ti
 * piacciono), come Spotify: ci sono quando lo smart e' scelto e la pagina lo
 * ammette. Gli stessi del server che arrivano in coda (src/mixes.ts).
 * `id` e' una stringa, non la sorgente: ricaricare la pagina dopo un "+" non
 * deve richiederli e perdere i simili appena aggiunti. */
export function pagePicks(id: () => string | undefined) {
	const state = $state({ songs: [] as Song[] })
	const on = $derived(!!id() && player.q.shuffle && !!player.q.smart)
	$effect(() => {
		const context = id()
		if (!on || !context) return void (state.songs = [])
		let live = true
		fetch(`/app/api/smart/${encodeURIComponent(context)}`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : { song: [] }))
			.then((r: { song?: Song[] }) => live && (state.songs = r.song ?? []))
			.catch(() => {})
		return () => (live = false)
	})
	return state
}
