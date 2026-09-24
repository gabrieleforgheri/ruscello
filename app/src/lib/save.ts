import type { Song } from './subsonic.ts'
import { library } from './library.svelte.ts'
import { openSheet } from './sheet.svelte.ts'
import SaveTo from '../components/SaveTo.svelte'

/** Il + accanto a un brano, come Spotify: il primo tocco lo mette nei brani
 *  che ti piacciono; quando e' gia' salvato apre "Aggiungi alla playlist"
 *  (SaveTo), dove si toglie anche dai preferiti. */
export function saveSong(song: Song) {
	if (!library.has(song.id)) library.toggle({ kind: 'song', value: song })
	else openSheet(SaveTo, { song })
}
