import { getDb, getSetting } from './db.ts'
import { norm, rank, score } from './rank.ts'

/* ---------- id Subsonic <-> id Deezer ----------
 * Gli id Subsonic sono stringhe opache: ci mettiamo dentro il tipo e l'id
 * Deezer, cosi' qualunque risultato di ricerca e' subito riproducibile senza
 * averlo prima importato da qualche parte. */

export type Kind = 'track' | 'album' | 'artist' | 'playlist'
const PREFIX: Record<Kind, string> = { track: 'tr', album: 'al', artist: 'ar', playlist: 'dp' }

export const trackId = (n: string | number) => `tr-${n}`
export const albumId = (n: string | number) => `al-${n}`
export const artistId = (n: string | number) => `ar-${n}`
export const dzPlaylistId = (n: string | number) => `dp-${n}`

export function parseId(id: string): { kind: Kind; deezerId: string } | undefined {
	const m = /^(tr|al|ar|dp)-(\d+)$/.exec(id ?? '')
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
			// Deezer localizza i nomi dei generi sull'IP del chiamante: senza
			// questa intestazione un server in Svezia risponde "Alternativmusik".
			const res = await fetch(`${API}${path}`, {
				headers: { 'User-Agent': 'ruscello', 'Accept-Language': getSetting('language') || 'it' }
			})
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

function img(
	obj: Record<string, unknown> | undefined,
	prefix: 'cover' | 'picture',
	folder = prefix === 'cover' ? 'cover' : 'artist'
): string | undefined {
	if (!obj) return undefined
	const explicitUrl = obj[`${prefix}_xl`] ?? obj[`${prefix}_big`] ?? obj[prefix]
	if (typeof explicitUrl === 'string' && explicitUrl) return explicitUrl
	const md5 = obj.md5_image
	if (typeof md5 === 'string' && md5)
		return `https://e-cdns-images.dzcdn.net/images/${folder}/${md5}/1000x1000-000000-80-0-0.jpg`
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

/** Una playlist Deezer viaggia come se fosse un album: il protocollo Subsonic
 *  non ha una categoria "playlist remota", e cosi' e' subito sfogliabile e
 *  riproducibile ovunque un album lo sia. Il curatore prende il posto
 *  dell'artista ("Filtr France", "Deezer Artist Editor"). */
export function toDzPlaylist(raw: Raw): CAlbum {
	return {
		id: dzPlaylistId(raw.id),
		kind: 'album',
		deezerId: String(raw.id),
		name: raw.title ?? 'Sconosciuto',
		artist: raw.creator?.name ?? raw.user?.name ?? 'Deezer',
		artistId: '',
		cover: img(raw, 'picture', 'playlist'),
		trackCount: raw.nb_tracks,
		duration: raw.duration,
		popularity: raw.fans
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

/** Le playlist Deezer passano da qui come album: chi chiama `getAlbum` (dettaglio
 *  album, getMusicDirectory, albumInfo) le sfoglia senza sapere che lo sono. */
export async function getDzPlaylist(id: string): Promise<{ album: CAlbum; tracks: CTrack[] } | undefined> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'playlist') return undefined
	const raw = await dz<Raw>(`/playlist/${parsed.deezerId}`)
	const album = toDzPlaylist(raw)
	let data: Raw[] = raw.tracks?.data ?? []
	// /playlist/{id} tronca la tracklist: le playlist editoriali arrivano a
	// centinaia di brani e senza questa seconda chiamata ne mostreremmo 25.
	if (raw.nb_tracks > data.length)
		data = (await dz<{ data: Raw[] }>(`/playlist/${parsed.deezerId}/tracks?limit=${Math.min(1000, raw.nb_tracks)}`))
			.data ?? data
	const tracks = data.map((t, i) => {
		const track = toTrack(t)
		track.track ??= i + 1
		track.disc ??= 1
		return track
	})
	rememberAll([album, ...tracks])
	return { album, tracks }
}

export async function getAlbum(id: string): Promise<{ album: CAlbum; tracks: CTrack[] } | undefined> {
	const parsed = parseId(id)
	if (parsed?.kind === 'playlist') return getDzPlaylist(id)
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
		track.genre ??= album.genre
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

export type SearchResult = { artists: CArtist[]; albums: CAlbum[]; tracks: CTrack[]; playlists: CAlbum[] }

const PLAYLIST_POP_CEILING = 1e5 // i fan di una playlist editoriale

const ARTIST_POP_CEILING = 2e7 // nb_fan arriva a decine di milioni

/** Quanto vale, per un artista o un album, l'essere dietro a una traccia che
 *  risponde bene alla query. Il valore segue la *posizione* della traccia, non
 *  la sua popolarita' assoluta: chi sta in cima alle tracce sta in cima anche
 *  agli artisti. Contarlo sulla popolarita' faceva vincere un featuring piu'
 *  famoso ("sfera ebbasta" restituiva SCH). Il primo posto batte anche un
 *  omonimo esatto e molto seguito (~0,97), ed e' il caso da ribaltare: cercando
 *  "bohemian rhapsody" si vuole Queen, non il gruppo che si chiama cosi'. */
const EVIDENCE_FLOOR = 0.65
const EVIDENCE_DEPTH = 20
export const evidence = (position: number) =>
	1 - (1 - EVIDENCE_FLOOR) * Math.min(1, position / EVIDENCE_DEPTH)

/** Tiene un solo elemento per chiave, quello col punteggio piu' alto. */
export function dedupe<T>(items: T[], key: (item: T) => string, weight: (item: T) => number): T[] {
	const best = new Map<string, T>()
	for (const item of items) {
		const k = key(item)
		const prev = best.get(k)
		if (!prev || weight(item) > weight(prev)) best.set(k, item)
	}
	return [...best.values()]
}

type Candidate<T> = { item: T; relevance: number }

/** Raccoglie candidati dalle due fonti (ricerca per nome e deduzione dalle
 *  tracce) tenendo per ogni id il punteggio migliore e i metadati piu' ricchi. */
function collector<T extends { id: string }>(richness: (item: T) => number) {
	const byId = new Map<string, Candidate<T>>()
	return {
		offer(item: T, relevance: number) {
			const prev = byId.get(item.id)
			if (!prev) {
				byId.set(item.id, { item, relevance })
				return
			}
			prev.relevance = Math.max(prev.relevance, relevance)
			if (richness(item) > richness(prev.item)) prev.item = item
		},
		ranked(): Candidate<T>[] {
			return [...byId.values()].sort((a, b) => b.relevance - a.relevance)
		}
	}
}

/** Ricerca su tutto Deezer, riordinata con il nostro ranking. */
export async function search(
	query: string,
	limits: { artists?: number; albums?: number; tracks?: number; playlists?: number } = {}
): Promise<SearchResult> {
	const q = query.trim()
	if (!q) return { artists: [], albums: [], tracks: [], playlists: [] }
	const want = {
		artists: limits.artists ?? 10,
		albums: limits.albums ?? 20,
		tracks: limits.tracks ?? 40,
		playlists: limits.playlists ?? 10
	}
	const ask = (n: number) => Math.min(100, Math.max(n * 3, 30)) // sovracampiona, poi riordina

	const [rawTracks, rawAlbums, rawArtists, rawPlaylists] = await Promise.all([
		dz<{ data: Raw[] }>(`/search?q=${encodeURIComponent(q)}&limit=${ask(want.tracks || 20)}`),
		want.albums ? dz<{ data: Raw[] }>(`/search/album?q=${encodeURIComponent(q)}&limit=${ask(want.albums)}`) : { data: [] },
		want.artists ? dz<{ data: Raw[] }>(`/search/artist?q=${encodeURIComponent(q)}&limit=${ask(want.artists)}`) : { data: [] },
		want.playlists
			? dz<{ data: Raw[] }>(`/search/playlist?q=${encodeURIComponent(q)}&limit=${ask(want.playlists)}`)
			: { data: [] }
	])

	// --- tracce: la stessa canzone torna su piu' pubblicazioni, ne resta una ---
	const tracks = rank(
		q,
		dedupe(
			(rawTracks.data ?? []).map((t) => toTrack(t)),
			(t) => `${norm(t.artist)}|${norm(t.title)}`,
			(t) => t.popularity ?? 0
		).map((t) => Object.assign(t, { title: t.title, artist: t.artist }))
	)
	const topTracks = tracks.slice(0, want.tracks)

	// --- artisti ---
	const artists = collector<CArtist>((a) => (a.cover ? 2 : 0) + (a.albumCount ? 1 : 0))
	for (const raw of rawArtists.data ?? []) {
		const artist = toArtist(raw)
		artists.offer(
			artist,
			score(q, { title: artist.name, popularity: artist.popularity, popularityCeiling: ARTIST_POP_CEILING })
		)
	}
	tracks.slice(0, EVIDENCE_DEPTH).forEach((track, position) => {
		if (!track.artistId) return
		artists.offer(
			{ id: track.artistId, kind: 'artist', deezerId: track.artistId.slice(3), name: track.artist },
			evidence(position)
		)
	})

	// --- album ---
	const albums = collector<CAlbum>((a) => (a.trackCount ? 2 : 0) + (a.year ? 1 : 0))
	for (const raw of rawAlbums.data ?? []) {
		const album = toAlbum(raw)
		// /search/album non restituisce nessun campo di popolarita\u0027: qui conta
		// solo il testo, ed e\u0027 il motivo per cui da solo fa vincere le cover.
		albums.offer(album, score(q, { title: album.name, artist: album.artist }))
	}
	tracks.slice(0, EVIDENCE_DEPTH).forEach((track, position) => {
		if (!track.albumId) return
		albums.offer(
			{
				id: track.albumId,
				kind: 'album',
				deezerId: track.albumId.slice(3),
				name: track.album,
				artist: track.artist,
				artistId: track.artistId,
				cover: track.cover,
				year: track.year
			},
			evidence(position)
		)
	})

	// --- playlist: restano in un elenco a parte, non competono con gli album ---
	const dzPlaylists = (rawPlaylists.data ?? [])
		.filter((p) => p.nb_tracks > 0)
		.map((p) => ({
			item: toDzPlaylist(p),
			s: score(q, { title: String(p.title ?? ''), popularity: p.fans, popularityCeiling: PLAYLIST_POP_CEILING })
		}))
		.sort((a, b) => b.s - a.s)
		.slice(0, want.playlists)
		.map((x) => x.item)

	// Edizioni diverse dello stesso album (remaster, deluxe, ristampe) collassano.
	const result: SearchResult = {
		tracks: topTracks,
		playlists: dzPlaylists,
		artists: dedupe(artists.ranked(), (c) => norm(c.item.name), (c) => c.relevance)
			.sort((a, b) => b.relevance - a.relevance)
			.slice(0, want.artists)
			.map((c) => c.item),
		albums: dedupe(albums.ranked(), (c) => `${norm(c.item.name)}|${norm(c.item.artist)}`, (c) => c.relevance)
			.sort((a, b) => b.relevance - a.relevance)
			.slice(0, want.albums)
			.map((c) => c.item)
	}
	rememberAll([...result.tracks, ...result.albums, ...result.artists, ...result.playlists])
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

/* ---------- generi ----------
 * Non abbiamo tag sui file: i generi sono quelli di Deezer, e la navigazione
 * per genere usa le sue classifiche. Senza questo, la sezione Generi di un
 * client resta vuota, perche' ne' /search ne' /track restituiscono un genere. */

let genreCache: { list: { id: string; name: string }[]; at: number } | undefined

export async function genres(): Promise<{ id: string; name: string }[]> {
	if (genreCache && Date.now() - genreCache.at < TTL) return genreCache.list
	const raw = await dz<{ data: Raw[] }>('/genre')
	const list = (raw.data ?? [])
		.filter((g) => String(g.id) !== '0') // "Tutti" non e' un genere
		.map((g) => ({ id: String(g.id), name: String(g.name) }))
	genreCache = { list, at: Date.now() }
	return list
}

async function genreId(name: string): Promise<string | undefined> {
	const wanted = norm(name)
	return (await genres()).find((g) => norm(g.name) === wanted)?.id
}

/** Conteggi di cio' che abbiamo gia' visto: un client li mostra accanto al
 *  nome, e crescono con l'uso. Zero non toglie il genere dall'elenco. */
export async function genreCounts() {
	const rows = getDb()
		.prepare(
			`SELECT json_extract(json, '$.genre') AS value,
			        SUM(kind = 'track') AS songCount,
			        SUM(kind = 'album') AS albumCount
			 FROM entities WHERE value IS NOT NULL AND value != '' GROUP BY value`
		)
		.all() as { value: string; songCount: number; albumCount: number }[]
	const seen = new Map(rows.map((r) => [norm(r.value), r]))
	return (await genres()).map((g) => ({
		value: g.name,
		songCount: seen.get(norm(g.name))?.songCount ?? 0,
		albumCount: seen.get(norm(g.name))?.albumCount ?? 0
	}))
}

export async function tracksByGenre(genre: string, limit: number, offset: number): Promise<CTrack[]> {
	const id = await genreId(genre)
	if (!id) return []
	const raw = await dz<{ data: Raw[] }>(`/chart/${id}/tracks?limit=${Math.min(100, limit + offset)}`)
	const tracks = (raw.data ?? []).map((t) => {
		const track = toTrack(t)
		track.genre ??= genre
		return track
	})
	rememberAll(tracks)
	return tracks.slice(offset, offset + limit)
}

export async function albumsByGenre(genre: string, limit: number, offset: number): Promise<CAlbum[]> {
	const id = await genreId(genre)
	if (!id) return []
	const raw = await dz<{ data: Raw[] }>(`/chart/${id}/albums?limit=${Math.min(100, limit + offset)}`)
	const albums = (raw.data ?? []).map((a) => {
		const album = toAlbum(a)
		album.genre ??= genre
		return album
	})
	rememberAll(albums)
	return albums.slice(offset, offset + limit)
}

/** Un id arrivato da una ricerca puo' non essere ancora in cache: prima di
 *  metterlo in playlist o tra i preferiti ci assicuriamo di avere i metadati,
 *  altrimenti la playlist mostrerebbe righe vuote. */
export async function ensureTracks(ids: string[]) {
	await Promise.all(
		ids.filter((id) => id.startsWith('tr-') && !cached(id, true)).map((id) => getTrack(id).catch(() => undefined))
	)
}
