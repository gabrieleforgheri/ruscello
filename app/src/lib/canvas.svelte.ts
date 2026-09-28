import { player } from './player.svelte.ts'
import { canvasAllowed } from './settings.svelte.ts'

/* Spotify's Canvas for the current track (src/spotify.ts): a short looping
 * video shown instead of the cover in the big player, the desktop panel and
 * the full-window view. A few MB: allowed per network in Settings; never with
 * Save-Data or reduced motion. Asked once per track. */
const cache = new Map<string, Promise<string | undefined>>()
export const nowCanvas = $state<{ id?: string; url?: string }>({})

$effect.root(() => {
	$effect(() => {
		const id = player.current?.id
		if (id === nowCanvas.id) return
		nowCanvas.id = id
		nowCanvas.url = undefined
		const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
		if (!id || !canvasAllowed() || !navigator.onLine || saveData || matchMedia('(prefers-reduced-motion: reduce)').matches) return
		if (!cache.has(id))
			cache.set(
				id,
				fetch(`/app/api/brano/${encodeURIComponent(id)}/canvas`, { credentials: 'same-origin' })
					.then((r) => (r.ok ? r.json() : {}))
					.then((d: { url?: string }) => d.url)
					.catch(() => undefined)
			)
		cache.get(id)!.then((url) => {
			if (nowCanvas.id === id) nowCanvas.url = url
		})
	})
})

/** Pauses a Canvas video with the player, like Spotify. Use as `use:followPlayer`. */
export function followPlayer(video: HTMLVideoElement) {
	const destroy = $effect.root(() => {
		$effect(() => {
			if (player.playing) video.play().catch(() => {})
			else video.pause()
		})
	})
	return { destroy }
}
