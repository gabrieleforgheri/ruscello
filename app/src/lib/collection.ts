import { getAlbum, getPlaylist, topSongs, type Album, type Artist, type Playlist, type Song } from './subsonic.ts'
import { getMix, isMix } from './mixes.ts'

/** I brani di un album, di una playlist o (i piu' ascoltati) di un artista:
 *  per metterli in coda o scaricarli da un menu. */
export type Collection = { kind: 'album'; value: Album } | { kind: 'playlist'; value: Playlist } | { kind: 'artist'; value: Artist }
export async function songsOf(c: Collection): Promise<Song[]> {
	if (c.kind === 'album') return c.value.song ?? (await getAlbum(c.value.id)).song ?? []
	if (c.kind === 'playlist') return c.value.entry ?? (await (isMix(c.value.id) ? getMix(c.value.id) : getPlaylist(c.value.id))).entry ?? []
	return topSongs(c.value.name)
}
