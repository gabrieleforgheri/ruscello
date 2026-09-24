import { lyrics as fetchLyrics, type Lyrics } from './subsonic.ts'
import { player } from './player.svelte.ts'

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
			if (nowLyrics.id === id) nowLyrics.value = l
		})
	})
})
