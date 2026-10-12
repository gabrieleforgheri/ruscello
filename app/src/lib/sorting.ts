import type { Song } from './subsonic.ts'

/* L'ordinamento e il filtro di playlist e preferiti. "Personalizzato" e'
 * l'ordine della playlist; la ricerca guarda titolo, artista e album. */
export type SongSort = 'custom' | 'title' | 'artist' | 'album' | 'added'

export const norm = (s = '') => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The words of a search, without accents, case or punctuation ("Top 50 - Italia" → top, 50, italia). */
export const words = (s: string) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Every word of the query is somewhere in the text: "top 50 ita" finds "Top 50 - Italia". */
export function hasWords(text: string, query: string) {
	const hay = norm(text)
	const w = words(query)
	return w.length > 0 && w.every((x) => hay.includes(x))
}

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

/** The genre chips of Liked Songs, like Spotify: only from `min` songs, the `max` most common genres. */
export function topGenres(songs: Song[], min: number, max: number): string[] {
	if (songs.length < min) return []
	const count = new Map<string, number>()
	for (const s of songs) if (s.genre) count.set(s.genre, (count.get(s.genre) ?? 0) + 1)
	return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([g]) => g)
}
