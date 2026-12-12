import { lyrics as fetchLyrics, type Lyrics } from './subsonic.ts'
import { player } from './player.svelte.ts'
import { me } from './me.svelte.ts'

/* Il testo del brano in corso, chiesto una volta per brano e ricordato. */
const cache = new Map<string, Promise<Lyrics | undefined>>()
export const nowLyrics = $state<{ id?: string; value?: Lyrics }>({})

$effect.root(() => {
	$effect(() => {
		const id = player.current?.id
		if (!id || id === nowLyrics.id) return
		nowLyrics.id = id
		nowLyrics.value = undefined
		if (!cache.has(id)) cache.set(id, fetchLyrics(id).catch(() => undefined))
		cache.get(id)!.then((l) => {
			if (nowLyrics.id !== id) return
			nowLyrics.value = l
			// the server answers with the lines while the word timings are still on their
			// way (a source can take ~9 s): asked once more, they replace the lines
			if (l?.synced && !l.cueLine) setTimeout(() => {
				if (nowLyrics.id !== id) return
				const again = fetchLyrics(id).catch(() => undefined)
				again.then((w) => {
					if (!w?.cueLine) return
					cache.set(id, again)
					if (nowLyrics.id === id) nowLyrics.value = w
				})
			}, me.wordLyricsRetryMs)
		})
	})
})
