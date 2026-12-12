import { daylistCover } from './daylist-cover.ts'
/* Il client Subsonic dell'app. Niente credenziali: l'app sta sulla stessa
 * origine di Ruscello e vale il cookie della sessione (src/sso.ts), che il
 * server accetta solo con Sec-Fetch-Site: same-origin, cioe' da qui. */

export type Song = {
	id: string
	title: string
	/** OpenSubsonic, from Deezer: volume normalization (lib/normalize.ts) */
	replayGain?: { trackGain?: number }
	artist?: string
	artistId?: string
	artists?: { id: string; name: string }[]
	album?: string
	albumId?: string
	coverArt?: string
	duration?: number
	track?: number
	discNumber?: number
	year?: number
	genre?: string
	starred?: string
	explicitStatus?: string
	/** not Subsonic: in Ruscello's search, found by its lyrics on Spotify */
	lyricsMatch?: boolean
	/** not Subsonic: in a Blend, who brought the song (their faces on the row) */
	blendBy?: { name: string; avatar: string | null }[]
	/** not Subsonic: in a Jam, who added the song (their face in the queue) */
	jamBy?: { id: string; name: string; avatar: string | null }
}

export type Album = {
	id: string
	name: string
	artist?: string
	artistId?: string
	coverArt?: string
	songCount?: number
	duration?: number
	year?: number
	genre?: string
	starred?: string
	song?: Song[]
	/** OpenSubsonic: the album page's footer, like Spotify */
	releaseDate?: { year?: number; month?: number; day?: number }
	recordLabels?: { name: string }[]
	/** OpenSubsonic, from Deezer's record_type: album, single, ep, compilation */
	releaseTypes?: string[]
}

/** The artist page's groups, like Spotify: Albums, Singles and EPs, Compilations. Without
 *  Deezer's type (albums cached before it was kept), 3 songs or fewer is a single. */
export function releaseGroup(a: Album): 'album' | 'single' | 'compilation' {
	const type = a.releaseTypes?.[0]
	if (type === 'compilation') return 'compilation'
	if (type === 'single' || type === 'ep') return 'single'
	if (type === 'album') return 'album'
	return (a.songCount ?? 0) <= 3 ? 'single' : 'album'
}

export type Artist = {
	id: string
	name: string
	coverArt?: string
	artistImageUrl?: string
	albumCount?: number
	starred?: string
	album?: Album[]
}

export type Playlist = {
	id: string
	name: string
	comment?: string
	owner?: string
	public?: boolean
	/** key of the share link, only on one's own playlists (src/playlists.ts shareKey) */
	chiave?: string
	songCount?: number
	duration?: number
	coverArt?: string
	changed?: string
	entry?: Song[]
}

export type Genre = { value: string; songCount?: number; albumCount?: number }
export type LyricLine = { start?: number; end?: number; value: string }
/** OpenSubsonic songLyrics v2: a word's times in ms */
export type Cue = { start: number; end?: number; value: string; byteStart: number; byteEnd: number }
export type CueLine = { index: number; cue: Cue[] }
export type Lyrics = { synced?: boolean; line?: LyricLine[]; cueLine?: CueLine[] }

const COMMON = { f: 'json', v: '1.16.1', c: 'yG Music' }
type Params = Record<string, string | number | boolean | undefined | (string | number)[]>

/** La sessione e' finita (30 giorni, o "Esci" altrove): api() rimanda al
 *  login, che poi torna alla pagina in cui si era. */
export class NoSession extends Error {}

function query(params: Params): string {
	const q = new URLSearchParams(COMMON)
	for (const [k, v] of Object.entries(params)) {
		if (Array.isArray(v)) for (const x of v) q.append(k, String(x))
		else if (v !== undefined) q.set(k, String(v))
	}
	return q.toString()
}

export async function api<T = Record<string, unknown>>(method: string, params: Params = {}): Promise<T> {
	const res = await fetch(`/rest/${method}?${query(params)}`, { credentials: 'same-origin' })
	const body = (await res.json())['subsonic-response']
	if (body.status !== 'ok') {
		// senza un cookie valido il server cerca le credenziali Subsonic: manca "u"
		if (body.error?.code === 40 || body.error?.message === 'Parametro mancante: u') {
			login()
			throw new NoSession()
		}
		throw new Error(body.error?.message ?? method)
	}
	return body as T
}

export const coverUrl = (id: string | undefined, size = 300) => (id?.startsWith('dl:') ? daylistCover(id.slice(3)) : id ? `/rest/getCoverArt?${query({ id, size })}` : '')
export const streamUrl = (id: string, quality: { format?: string; maxBitRate?: number } = {}) => `/rest/stream?${query({ id, ...quality })}`
/** The same file saved before it plays (songs ahead, downloads): the server does not take it as playing. */
export const aheadUrl = (id: string, quality: { format?: string; maxBitRate?: number } = {}) => `${streamUrl(id, quality)}&ahead=1`
/** Subsonic errors come as 200 with JSON: only audio is a song. */
export const isAudio = (res: Response) => res.ok && /^audio\//.test(res.headers.get('content-type') ?? '')

export function login() {
	location.href = `/auth/login?torna=${encodeURIComponent(location.pathname)}`
}

/* ---------- le chiamate che usano le pagine ---------- */

export const albumList = (type: string, size = 20, extra: Params = {}) =>
	api<{ albumList2: { album?: Album[] } }>('getAlbumList2', { type, size, ...extra }).then((r) => r.albumList2.album ?? [])

export const getAlbum = (id: string) => api<{ album: Album }>('getAlbum', { id }).then((r) => r.album)
export const getArtist = (id: string) => api<{ artist: Artist }>('getArtist', { id }).then((r) => r.artist)
export const getPlaylist = (id: string, chiave?: string) => api<{ playlist: Playlist }>('getPlaylist', chiave ? { id, chiave } : { id }).then((r) => r.playlist)
export const getPlaylists = () => api<{ playlists: { playlist?: Playlist[] } }>('getPlaylists').then((r) => r.playlists.playlist ?? [])
export const getGenres = () => api<{ genres: { genre?: Genre[] } }>('getGenres').then((r) => r.genres.genre ?? [])

export const artistInfo = (id: string) =>
	api<{ artistInfo2: { largeImageUrl?: string; biography?: string; similarArtist?: Artist[] } }>('getArtistInfo2', { id, count: 12 }).then((r) => r.artistInfo2)

export const topSongs = (artist: Pick<Artist, 'id' | 'name'>, count = 10) =>
	api<{ topSongs: { song?: Song[] } }>('getTopSongs', { artist: artist.name, id: artist.id, count }).then((r) => r.topSongs.song ?? [])

export const similarSongs = (id: string, count = 50) =>
	api<{ similarSongs2: { song?: Song[] } }>('getSimilarSongs2', { id, count }).then((r) => r.similarSongs2.song ?? [])

export const songsByGenre = (genre: string, count = 50) =>
	api<{ songsByGenre: { song?: Song[] } }>('getSongsByGenre', { genre, count }).then((r) => r.songsByGenre.song ?? [])

export type Starred = { artist: Artist[]; album: Album[]; song: Song[] }
export const getStarred = () =>
	api<{ starred2: Partial<Starred> }>('getStarred2').then((r) => ({ artist: r.starred2.artist ?? [], album: r.starred2.album ?? [], song: r.starred2.song ?? [] }))

export type SearchResult = { artist: Artist[]; album: Album[]; song: Song[]; playlist: Album[] }
export const search = (query: string, size = 20) =>
	api<{ searchResult3: Partial<SearchResult> }>('search3', { query, artistCount: size, albumCount: size, songCount: size * 2 }).then((r) => ({
		artist: r.searchResult3.artist ?? [],
		album: r.searchResult3.album ?? [],
		song: r.searchResult3.song ?? [],
		playlist: r.searchResult3.playlist ?? []
	}))

/** Testi sincronizzati (OpenSubsonic); se non ci sono, quelli semplici. */
export async function lyrics(id: string): Promise<Lyrics | undefined> {
	const r = await api<{ lyricsList?: { structuredLyrics?: Lyrics[] } }>('getLyricsBySongId', { id, enhanced: true })
	const all = r.lyricsList?.structuredLyrics ?? []
	return all.find((l) => l.synced && l.line?.some((x) => x.start !== undefined)) ?? all[0]
}
