import type { Song } from './subsonic.ts'

/* L'ordinamento e il filtro di playlist e preferiti. "Personalizzato" e'
 * l'ordine della playlist; la ricerca guarda titolo, artista e album. */
export type SongSort = 'custom' | 'title' | 'artist' | 'album' | 'added'

export const norm = (s = '') => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function arrange(songs: Song[], sort: SongSort, filter: string): { song: Song; index: number }[] {
	const q = norm(filter.trim())
	let list = songs.map((song, index) => ({ song, index }))
	if (q) list = list.filter(({ song }) => [song.title, song.artist, song.album].some((x) => norm(x).includes(q)))
	const by = (key: 'title' | 'artist' | 'album') => (a: { song: Song }, b: { song: Song }) => (a.song[key] ?? '').localeCompare(b.song[key] ?? '', undefined, { sensitivity: 'base' })
	if (sort === 'title' || sort === 'artist' || sort === 'album') list.sort(by(sort))
	// gli ultimi aggiunti sono in fondo alla playlist
	if (sort === 'added') list.reverse()
	return list
}
