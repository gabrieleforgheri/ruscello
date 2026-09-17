import { getDb } from './db.ts'
import { rank } from './rank.ts'

/* ---------- id Subsonic <-> id Deezer ----------
 * Gli id Subsonic sono stringhe opache: ci mettiamo dentro il tipo e l'id
 * Deezer, cosi' qualunque risultato di ricerca e' subito riproducibile senza
 * averlo prima importato da qualche parte. */

export type Kind = 'track' | 'album' | 'artist'
const PREFIX: Record<Kind, string> = { track: 'tr', album: 'al', artist: 'ar' }

export const trackId = (n: string | number) => `tr-${n}`
export const albumId = (n: string | number) => `al-${n}`
export const artistId = (n: string | number) => `ar-${n}`

export function parseId(id: string): { kind: Kind; deezerId: string } | undefined {
	const m = /^(tr|al|ar)-(\d+)$/.exec(id ?? '')
	if (!m) return undefined
	const kind = (Object.keys(PREFIX) as Kind[]).find((k) => PREFIX[k] === m[1])!
	return { kind, deezerId: m[2]! }
}

/* ---------- modelli interni ---------- */

export type CArtist = {
	id: string
	kind: 'artist'
	deezerId: string
	name: string
	cover?: string
	albumCount?: number
	popularity?: number
}

export type CAlbum = {
	id: string
	kind: 'album'
	deezerId: string
	name: string
	artist: string
	artistId: string
	cover?: string
	year?: number
	trackCount?: number
	genre?: string
	duration?: number
	popularity?: number
}

export type CTrack = {
	id: string
	kind: 'track'
	deezerId: string
	title: string
	artist: string
	artistId: string
	album: string
	albumId: string
	cover?: string
	duration: number
	track?: number
	disc?: number
	year?: number
	genre?: string
	isrc?: string
	explicit?: boolean
	popularity?: number
}

export type CEntity = CArtist | CAlbum | CTrack

/* ---------- client API pubblica Deezer ----------
 * I metadati arrivano da api.deezer.com (niente credenziali, ha il campo
 * `rank` che serve al ranking). Gli account lucida restano dedicati allo
 * streaming e ai testi sincronizzati. */

const API = 'https://api.deezer.com'
let inFlight = 0
const queue: (() => void)[] = []

// ponytail: gate di concorrenza fisso a 8; Deezer limita a ~50 req/5s.
// Se servisse davvero, qui andrebbe un token bucket.
async function gate<T>(fn: () => Promise<T>): Promise<T> {
	if (inFlight >= 8) await new Promise<void>((r) => queue.push(r))
	inFlight++
	try {
		return await fn()
	} finally {
		inFlight--
		queue.shift()?.()
	}
}

async function dz<T>(path: string): Promise<T> {
	return gate(async () => {
		for (let attempt = 0; attempt < 2; attempt++) {
			const res = await fetch(`${API}${path}`, { headers: { 'User-Agent': 'ruscello' } })
			const body = (await res.json()) as { error?: { type: string; message: string } }
			if (!body?.error) return body as T
			if (body.error.type === 'Exception' && /quota/i.test(body.error.message ?? '')) {
				await new Promise((r) => setTimeout(r, 1500))
				continue
			}
			throw new Error(`Deezer: ${body.error.type} ${body.error.message ?? ''}`)
		}
		throw new Error('Deezer: quota superata')
	})
}

function img(obj: Record<string, unknown> | undefined, prefix: 'cover' | 'picture'): string | undefined {
	if (!obj) return undefined
	const explicitUrl = obj[`${prefix}_xl`] ?? obj[`${prefix}_big`] ?? obj[prefix]
	if (typeof explicitUrl === 'string' && explicitUrl) return explicitUrl
	const md5 = obj.md5_image
	if (typeof md5 === 'string' && md5)
		return `https://e-cdns-images.dzcdn.net/images/${prefix === 'cover' ? 'cover' : 'artist'}/${md5}/1000x1000-000000-80-0-0.jpg`
	return undefined
}

const year = (d: unknown) => (typeof d === 'string' && d.length >= 4 ? Number(d.slice(0, 4)) : undefined)

/* ---------- normalizzazione ---------- */

type Raw = Record<string, any>

export function toArtist(raw: Raw): CArtist {
	return {
		id: artistId(raw.id),
		kind: 'artist',
		deezerId: String(raw.id),
		name: raw.name ?? 'Sconosciuto',
		cover: img(raw, 'picture'),
		albumCount: raw.nb_album,
		popularity: raw.nb_fan
	}
}

export function toAlbum(raw: Raw, fallbackArtist?: Raw): CAlbum {
	const artist = raw.artist ?? fallbackArtist
	return {
		id: albumId(raw.id),
		kind: 'album',
		deezerId: String(raw.id),
		name: raw.title ?? 'Sconosciuto',
		artist: artist?.name ?? 'Sconosciuto',
		artistId: artist?.id ? artistId(artist.id) : '',
		cover: img(raw, 'cover'),
		year: year(raw.release_date),
		trackCount: raw.nb_tracks,
		genre: raw.genres?.data?.[0]?.name,
		duration: raw.duration,
		popularity: raw.fans ?? raw.rank
	}
}

export function toTrack(raw: Raw, parentAlbum?: Raw, parentArtist?: Raw): CTrack {
	const album = raw.album ?? parentAlbum
	const artist = raw.artist ?? parentArtist
	return {
		id: trackId(raw.id),
		kind: 'track',
		deezerId: String(raw.id),
		title: raw.title_short || raw.title || 'Sconosciuto',
		artist: artist?.name ?? 'Sconosciuto',
		artistId: artist?.id ? artistId(artist.id) : '',
		album: album?.title ?? 'Sconosciuto',
		albumId: album?.id ? albumId(album.id) : '',
		cover: img(album, 'cover') ?? img(raw, 'cover'),
		duration: raw.duration ?? 0,
		track: raw.track_position,
		disc: raw.disk_number,
		year: year(raw.release_date ?? album?.release_date),
		isrc: raw.isrc,
		explicit: !!raw.explicit_lyrics,
		popularity: raw.rank
	}
}

/* ---------- cache dei metadati ---------- */

const TTL = 7 * 24 * 3600 * 1000

export function remember(entity: CEntity) {
	const name = entity.kind === 'track' ? entity.title : entity.name
	if (entity.kind === 'track') rememberSkeletons(entity)
	getDb()
		.prepare(
			`INSERT INTO entities (id, kind, name, json, updated_at) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json, updated_at = excluded.updated_at`
		)
		.run(entity.id, entity.kind, name, JSON.stringify(entity), Date.now())
}

/** Salvando una traccia teniamo anche uno stub del suo album e del suo artista:
 *  la libreria dell'utente si costruisce da li', e senza stub un brano messo
 *  tra i preferiti non comparirebbe in nessun album navigabile. */
function rememberSkeletons(track: CTrack) {
	const stub = getDb().prepare(
		'INSERT INTO entities (id, kind, name, json, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
	)
	if (track.albumId)
		stub.run(
			track.albumId,
			'album',
			track.album,
			JSON.stringify({
				id: track.albumId,
				kind: 'album',
				deezerId: track.albumId.slice(3),
				name: track.album,
				artist: track.artist,
				artistId: track.artistId,
				cover: track.cover,
				year: track.year
			} satisfies CAlbum),
			0 // updated_at=0: e' solo uno stub, la prossima lettura lo rinfresca
		)
	if (track.artistId)
		stub.run(
			track.artistId,
			'artist',
			track.artist,
			JSON.stringify({
				id: track.artistId,
				kind: 'artist',
				deezerId: track.artistId.slice(3),
				name: track.artist
			} satisfies CArtist),
			0
		)
}

export function rememberAll(entities: CEntity[]) {
	for (const e of entities) remember(e)
}

export function cached<T extends CEntity>(id: string, allowStale = false): T | undefined {
	const row = getDb().prepare('SELECT json, updated_at FROM entities WHERE id = ?').get(id) as
		| { json: string; updated_at: number }
		| undefined
	if (!row) return undefined
	if (!allowStale && Date.now() - row.updated_at > TTL) return undefined
	return JSON.parse(row.json) as T
}

/* ---------- letture ---------- */

export async function getTrack(id: string): Promise<CTrack | undefined> {
	const hit = cached<CTrack>(id)
	if (hit) return hit
	const parsed = parseId(id)
	if (parsed?.kind !== 'track') return cached<CTrack>(id, true)
	const track = toTrack(await dz<Raw>(`/track/${parsed.deezerId}`))
	remember(track)
	return track
}

export async function getAlbum(id: string): Promise<{ album: CAlbum; tracks: CTrack[] } | undefined> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'album') return undefined
	const raw = await dz<Raw>(`/album/${parsed.deezerId}`)
	const album = toAlbum(raw)
	// la tracklist di /album/{id} non porta track_position/disk_number: l'ordine
	// dell'array e' quello del disco, quindi lo usiamo come numero di traccia
	const tracks = (raw.tracks?.data ?? []).map((t: Raw, i: number) => {
		const track = toTrack(t, raw, t.artist ?? raw.artist)
		track.track ??= i + 1
		track.disc ??= 1
		track.year ??= album.year
		return track
	})
	rememberAll([album, ...tracks])
	return { album, tracks }
}

export async function getArtist(id: string): Promise<{ artist: CArtist; albums: CAlbum[] } | undefined> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'artist') return undefined
	const raw = await dz<Raw>(`/artist/${parsed.deezerId}`)
	const artist = toArtist(raw)
	const albums = await dz<{ data: Raw[] }>(`/artist/${parsed.deezerId}/albums?limit=100`)
	const parsedAlbums = (albums.data ?? []).map((a) => toAlbum(a, raw))
	rememberAll([artist, ...parsedAlbums])
	return { artist, albums: parsedAlbums }
}

export async function getArtistTop(id: string, limit = 50): Promise<CTrack[]> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'artist') return []
	const raw = await dz<{ data: Raw[] }>(`/artist/${parsed.deezerId}/top?limit=${limit}`)
	const tracks = (raw.data ?? []).map((t) => toTrack(t))
	rememberAll(tracks)
	return tracks
}

export async function getSimilarArtists(id: string, limit = 20): Promise<CArtist[]> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'artist') return []
	const raw = await dz<{ data: Raw[] }>(`/artist/${parsed.deezerId}/related?limit=${limit}`)
	const artists = (raw.data ?? []).map(toArtist)
	rememberAll(artists)
	return artists
}

export type SearchResult = { artists: CArtist[]; albums: CAlbum[]; tracks: CTrack[] }

/** Ricerca su tutto Deezer, riordinata con il nostro ranking. */
export async function search(
	query: string,
	limits: { artists?: number; albums?: number; tracks?: number } = {}
): Promise<SearchResult> {
	const q = query.trim()
	if (!q) return { artists: [], albums: [], tracks: [] }
	const want = { artists: limits.artists ?? 10, albums: limits.albums ?? 20, tracks: limits.tracks ?? 40 }
	const ask = (n: number) => Math.min(100, Math.max(n * 2, 20)) // sovracampiona, poi riordina

	const [tracks, albums, artists] = await Promise.all([
		want.tracks ? dz<{ data: Raw[] }>(`/search?q=${encodeURIComponent(q)}&limit=${ask(want.tracks)}`) : { data: [] },
		want.albums ? dz<{ data: Raw[] }>(`/search/album?q=${encodeURIComponent(q)}&limit=${ask(want.albums)}`) : { data: [] },
		want.artists ? dz<{ data: Raw[] }>(`/search/artist?q=${encodeURIComponent(q)}&limit=${ask(want.artists)}`) : { data: [] }
	])

	const result: SearchResult = {
		tracks: rank(
			q,
			(tracks.data ?? []).map((t) => {
				const track = toTrack(t)
				return Object.assign(track, { title: track.title, artist: track.artist })
			})
		).slice(0, want.tracks),
		albums: rank(
			q,
			(albums.data ?? []).map((a) => {
				const album = toAlbum(a)
				return Object.assign(album, { title: album.name, artist: album.artist })
			})
		).slice(0, want.albums),
		artists: rank(
			q,
			(artists.data ?? []).map((a) => {
				const artist = toArtist(a)
				// nb_fan arriva a decine di milioni: alza il tetto o vincerebbe sempre
				return Object.assign(artist, { title: artist.name, popularityCeiling: 2e7 })
			})
		).slice(0, want.artists)
	}
	// Query tipo "artista + titolo" non producono risultati in /search/artist:
	// in quel caso gli artisti li ricaviamo dalle tracce trovate.
	if (result.artists.length === 0 && result.tracks.length) {
		const seen = new Set<string>()
		result.artists = result.tracks
			.filter((t) => t.artistId && !seen.has(t.artistId) && seen.add(t.artistId))
			.slice(0, want.artists)
			.map((t) => ({ id: t.artistId, kind: 'artist', deezerId: t.artistId.slice(3), name: t.artist }))
	}
	rememberAll([...result.tracks, ...result.albums, ...result.artists])
	return result
}

/** Chart globali: servono a non mostrare una home vuota al primo avvio. */
export async function charts(): Promise<{ albums: CAlbum[]; tracks: CTrack[] }> {
	const raw = await dz<Raw>('/chart?limit=50')
	const albums = (raw.albums?.data ?? []).map((a: Raw) => toAlbum(a))
	const tracks = (raw.tracks?.data ?? []).map((t: Raw) => toTrack(t))
	rememberAll([...albums, ...tracks])
	return { albums, tracks }
}

/* ---------- interrogazioni sulla cache locale ---------- */

export function entityCount(): number {
	return (getDb().prepare('SELECT COUNT(*) AS n FROM entities').get() as { n: number }).n
}

export function genreCounts() {
	return getDb()
		.prepare(
			`SELECT json_extract(json, '$.genre') AS value,
			        SUM(kind = 'track') AS songCount,
			        SUM(kind = 'album') AS albumCount
			 FROM entities WHERE value IS NOT NULL AND value != ''
			 GROUP BY value ORDER BY value`
		)
		.all() as { value: string; songCount: number; albumCount: number }[]
}

export function tracksByGenre(genre: string, limit: number, offset: number): CTrack[] {
	const rows = getDb()
		.prepare(
			`SELECT json FROM entities WHERE kind = 'track'
			 AND lower(json_extract(json, '$.genre')) = lower(?)
			 ORDER BY name LIMIT ? OFFSET ?`
		)
		.all(genre, limit, offset) as { json: string }[]
	return rows.map((r) => JSON.parse(r.json) as CTrack)
}

/** Un id arrivato da una ricerca puo' non essere ancora in cache: prima di
 *  metterlo in playlist o tra i preferiti ci assicuriamo di avere i metadati,
 *  altrimenti la playlist mostrerebbe righe vuote. */
export async function ensureTracks(ids: string[]) {
	await Promise.all(
		ids.filter((id) => id.startsWith('tr-') && !cached(id, true)).map((id) => getTrack(id).catch(() => undefined))
	)
}
