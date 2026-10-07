import { untrack } from 'svelte'
import { player } from './player.svelte.ts'
import { library } from './library.svelte.ts'
import { isPrivate } from './private.svelte.ts'

/* Cosa si e' appena ascoltato, subito: il server conta un ascolto solo dopo
 * meta' brano (listens.ts), e un amico che aveva appena suonato una canzone
 * non la vedeva nella Home. Qui si ricorda da dove si e' suonato (album,
 * playlist, artista, preferiti; da ricerca e generi l'album del brano) e gli
 * artisti, che la Home manda al server come semi dei consigli. Resta sul
 * dispositivo; gli ascolti veri li ha il server. */

export type Recent = { kind: 'album' | 'playlist' | 'artist' | 'liked'; id: string; title: string; subtitle?: string; cover?: string }
const KEY = 'yg-music:recenti'
const saved = (() => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? 'null')
	} catch {
		return null
	}
})()
/** people: gli artisti appena ascoltati, col nome, per la libreria */
export const recents = $state<{ items: Recent[]; artists: string[]; people: { id: string; name: string }[] }>({ items: [], artists: [], people: [], ...saved })

// untrack: l'effetto legge recents e lo riscrive, senza non finirebbe mai
const add = (r: Recent, artistId?: string, artist?: string) => untrack(() => {
	// a private session leaves no trace on the device either
	if (isPrivate()) return
	recents.items = [r, ...recents.items.filter((x) => x.kind !== r.kind || x.id !== r.id)].slice(0, 20)
	if (artistId) recents.artists = [artistId, ...recents.artists.filter((a) => a !== artistId)].slice(0, 10)
	if (artistId && artist) recents.people = [{ id: artistId, name: artist }, ...recents.people.filter((a) => a.id !== artistId)].slice(0, 10)
	try {
		localStorage.setItem(KEY, JSON.stringify(recents))
	} catch {}
})

$effect.root(() => {
	$effect(() => {
		const song = player.current
		const c = player.context
		if (!song || !player.playing) return
		if (c?.kind === 'playlist' && c.id) {
			const p = library.playlists.find((x) => x.id === c.id)
			add({ kind: 'playlist', id: c.id, title: c.title, cover: p?.coverArt ?? song.coverArt }, song.artistId, song.artist)
		} else if (c?.kind === 'artist' && c.id) add({ kind: 'artist', id: c.id, title: c.title, cover: c.id }, song.artistId, song.artist)
		else if (c?.kind === 'liked') add({ kind: 'liked', id: 'liked', title: c.title }, song.artistId, song.artist)
		else if (c?.kind === 'album' && c.id) add({ kind: 'album', id: c.id, title: c.title, subtitle: song.artist, cover: song.coverArt }, song.artistId, song.artist)
		else if (song.albumId) add({ kind: 'album', id: song.albumId, title: song.album ?? '', subtitle: song.artist, cover: song.coverArt }, song.artistId, song.artist)
	})
})
