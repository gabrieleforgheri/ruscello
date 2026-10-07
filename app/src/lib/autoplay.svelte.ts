import { untrack } from 'svelte'
import { player } from './player.svelte.ts'
import { settings } from './settings.svelte.ts'
import type { Song } from './subsonic.ts'

/* Autoplay, like Spotify (owner's choice, 07/10/2026): when the last song of the queue starts,
 * similar songs are added after it (Track Mix of the last ones played, server mixes.autoplay),
 * so the music goes on and "Songs ahead" can save the next one. Per device in Settings, on by
 * default; not with repeat (it never runs out), nor as a Connect remote (the device that plays
 * does it). Asked once per song: offline or with no answer, the queue just ends as before. */

let askedFor: number | undefined

async function fill(key: number) {
	askedFor = key
	const list = player.q.list
	const played = list.slice(0, player.q.index + 1).map((e) => e.song.id).filter((id) => id.startsWith('tr-'))
	const queue = list.map((e) => e.song.id).filter((id) => id.startsWith('tr-'))
	const q = new URLSearchParams({ brani: played.slice(-10).join(','), escludi: queue.slice(-500).join(',') })
	try {
		const r = await fetch(`/app/api/autoplay?${q}`, { credentials: 'same-origin' })
		if (!r.ok) return
		const songs = ((await r.json()) as { song: Song[] }).song
		// still on that song and still at the end
		if (player.current && player.q.list[player.q.index]?.key === key && !player.upcoming.length) player.addAutoplay(songs)
	} catch {}
}

$effect.root(() => {
	$effect(() => {
		const e = player.q.list[player.q.index]
		if (!settings.autoplay || player.remote || player.repeat !== 'off' || !e || player.upcoming.length) return
		if (askedFor !== e.key) untrack(() => fill(e.key))
	})
})
