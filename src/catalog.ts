import { AsyncLocalStorage } from 'node:async_hooks'
import { getDb, getSetting, param, setSetting, transaction } from './db.ts'
import { trackArtists } from './deezer.ts'
import { spotifySearch, titleKey, type SpotifySearch } from './spotify.ts'
import { checkExit, exitBlocked, exitGen } from './uscita.ts'
import {
	baseTitle,
	byDeezerOrder,
	coverage,
	imitation,
	norm,
	popularity,
	score,
	similar,
	textScore
} from './rank.ts'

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
	/** YYYY-MM-DD from Deezer, and the record label: the album page's footer, like Spotify */
	releaseDate?: string
	label?: string
	/** Deezer's record_type: the artist page's Albums / Singles and EPs / Compilations */
	recordType?: 'album' | 'single' | 'ep' | 'compile'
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
	/** Deezer's `gain`: the track's loudness in dB (not a ReplayGain, see `E.song`), only from /track/{id} and the gateway: volume normalization */
	gain?: number
	/** Deezer's tempo, only from /track/{id} and the gateway; 0 when Deezer does not know it: the daylist's mood */
	bpm?: number
	/** Tutti gli artisti, principale compreso, con i loro id: se manca c'e'
	 *  solo `artist`. Vedi `withArtists`. */
	artists?: { id: string; name: string }[]
}

export type CEntity = CArtist | CAlbum | CTrack

/* ---------- client API pubblica Deezer ----------
 * I metadati arrivano da api.deezer.com (niente credenziali, ha il campo
 * `rank` che serve al ranking). Gli account lucida restano dedicati allo
 * streaming e ai testi sincronizzati. */

const API = 'https://api.deezer.com'
let inFlight = 0
const queue: (() => void)[] = []

// ponytail: gate di concorrenza fisso (deezerConcurrency); Deezer limita a ~50 req/5s.
// Se servisse davvero, qui andrebbe un token bucket.
async function gate<T>(fn: () => Promise<T>): Promise<T> {
	if (inFlight >= param('deezerConcurrency')) await new Promise<void>((r) => queue.push(r))
	inFlight++
	try {
		return await fn()
	} finally {
		inFlight--
		queue.shift()?.()
	}
}

// Background work (matching artists on Spotify) shares Deezer's quota with search: it goes
// only when nobody else has asked Deezer for its whole 5 s window, one call at a time.
const background = new AsyncLocalStorage<true>()
let lastForeground = 0
let lastBackground = 0

/** Runs `fn` so that its Deezer calls never compete with a search, and leave no memo behind. */
export const inBackground = <T>(fn: () => Promise<T>) => cancellation.exit(() => background.run(true, fn))

async function turn() {
	if (!background.getStore()) return void (lastForeground = Date.now())
	for (;;) {
		const wait = Math.max(lastForeground + 5000, lastBackground + param('deezerBackgroundGapMs')) - Date.now()
		if (wait <= 0) break
		await new Promise((r) => setTimeout(r, wait).unref())
	}
	lastBackground = Date.now()
}

/* Memoria breve delle risposte: chi scrive lettera per lettera, o apre il
 * popup di Feishin e poi la pagina dei risultati, rifa' le stesse chiamate a
 * pochi secondi di distanza. Dieci minuti bastano a coprirle senza servire
 * dati vecchi. Si conserva il testo e si rilegge a ogni uso, cosi' nessuno
 * puo' modificare per errore l'oggetto condiviso. */
const memo = new Map<string, { at: number; text: string }>()

/** Annullamento della ricerca in corso, visibile a ogni chiamata a Deezer
 *  che la ricerca fa, senza passarlo a mano per tutta la catena. */
const cancellation = new AsyncLocalStorage<AbortSignal>()

// Searches change with every keystroke and stay in memory for minutes; the
// rest (albums, artists, playlists, charts) changes rarely: kept for hours and
// on disk, so a restart does not redo the whole Home for everyone.
const isSearch = (path: string) => path.startsWith('/search')
const memoTtl = (path: string) => (isSearch(path) ? param('deezerMemoMinutes') * 60_000 : param('deezerMemoHours') * 3_600_000)
let stored = 0

function keep(path: string, text: string, at = Date.now()) {
	memo.delete(path) // reinserita in fondo: l'ordine della Map e' l'eta'
	memo.set(path, { at, text })
	if (memo.size > param('deezerMemoMax')) memo.delete(memo.keys().next().value!)
}

function recall(path: string): string | undefined {
	const hit = memo.get(path)
	if (hit && Date.now() - hit.at < memoTtl(path)) return hit.text
	if (isSearch(path)) return undefined
	const row = getDb().prepare('SELECT at, text FROM deezer_memo WHERE path = ?').get(path) as { at: number; text: string } | undefined
	if (!row || Date.now() - row.at >= memoTtl(path)) return undefined
	keep(path, row.text, row.at)
	return row.text
}

function store(path: string, text: string) {
	keep(path, text)
	if (isSearch(path)) return
	const db = getDb()
	db.prepare('INSERT INTO deezer_memo (path, at, text) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET at = excluded.at, text = excluded.text').run(path, Date.now(), text)
	// ponytail: expired and excess rows go every 200 writes, a timer if that ever lags
	if (++stored % 200 === 0) {
		db.prepare('DELETE FROM deezer_memo WHERE at < ?').run(Date.now() - memoTtl(path))
		db.prepare('DELETE FROM deezer_memo WHERE path NOT IN (SELECT path FROM deezer_memo ORDER BY at DESC LIMIT ?)').run(param('deezerMemoDiskMax'))
	}
}

async function dz<T>(path: string): Promise<T> {
	const hit = recall(path)
	if (hit !== undefined) return JSON.parse(hit) as T
	const signal = cancellation.getStore()
	signal?.throwIfAborted()
	// before the gate: a waiting background call holds no slot
	await turn()
	return gate(async () => {
		// una ricerca superata non consuma quota: se e' stata annullata mentre
		// aspettava il suo turno, la chiamata non parte proprio
		signal?.throwIfAborted()
		// Deezer concede ~50 richieste ogni 5 secondi per IP e una ricerca ne fa
		// una decina: chi scrive in fretta la raggiunge. Si riprova a distanza
		// crescente prima di arrendersi.
		for (let attempt = 0; attempt < param('deezerRetries'); attempt++) {
			// Deezer localizza i nomi dei generi sull'IP del chiamante: senza
			// questa intestazione un server in Svezia risponde "Alternativmusik".
			const res = await fetch(`${API}${path}`, {
				headers: { 'User-Agent': 'ruscello', 'Accept-Language': getSetting('language') || 'it' },
				signal
			}).catch((err) => {
				// no answer, not a search given up: maybe the exit is down (uscita.ts)
				if (!signal?.aborted) void checkExit()
				throw err
			})
			const text = await res.text()
			// Oltre la quota non sempre risponde l'API: a volte e' il CDN davanti,
			// con una pagina HTML invece del JSON "quota". E' lo stesso limite e si
			// aspetta allo stesso modo; prima faceva cadere l'intera ricerca, e chi
			// scriveva "the show must go on" restava senza risultati.
			let body: { error?: { type: string; message: string } }
			try {
				body = JSON.parse(text)
			} catch {
				// The same 403 page is the CDN's quota or a block on the whole IP
				// (seen 28/09/2026). A block moves to another exit or VPN server
				// (uscita.ts) and the retry leaves from the new IP at once; when no
				// exit answers, retrying only hammers Akamai.
				if (res.status === 403) {
					const before = exitGen()
					await checkExit()
					if (exitGen() !== before) continue
					if (exitBlocked()) throw new Error('Deezer: accesso negato da ogni uscita (HTTP 403)')
				}
				body = { error: { type: 'Exception', message: `quota (HTTP ${res.status}, risposta non JSON)` } }
			}
			if (!body?.error) {
				// thousands of rechecks would push the Home's answers out of the disk memo
				if (!background.getStore()) store(path, text)
				return body as T
			}
			if (body.error.type === 'Exception' && /quota/i.test(body.error.message ?? '')) {
				await new Promise((r) => setTimeout(r, param('deezerRetryDelayMs') * (attempt + 1)))
				signal?.throwIfAborted()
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
		popularity: raw.fans ?? raw.rank,
		releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(raw.release_date ?? '') && !raw.release_date!.startsWith('0000') ? raw.release_date : undefined,
		label: typeof raw.label === 'string' && raw.label ? raw.label : undefined,
		recordType: ['album', 'single', 'ep', 'compile'].includes(raw.record_type) ? raw.record_type : undefined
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
		// il titolo intero, etichetta di versione compresa: `title_short` la toglie,
		// e "Pensare Male (An Intimate Performance)" si presentava come l'originale
		title: raw.title || raw.title_short || 'Sconosciuto',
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
		popularity: raw.rank,
		gain: Number.isFinite(raw.gain) ? raw.gain : undefined,
		bpm: Number.isFinite(raw.bpm) ? raw.bpm : undefined,
		// /track/{id} li porta tutti; tracklist e ricerca no
		artists: Array.isArray(raw.contributors)
			? raw.contributors.map((c: Raw) => ({ id: artistId(c.id), name: String(c.name) }))
			: undefined
	}
}

/* ---------- cache dei metadati ---------- */


export function remember(entity: CEntity) {
	const name = entity.kind === 'track' ? entity.title : entity.name
	if (entity.kind === 'track') rememberSkeletons(entity)
	// Si fonde con cio' che e' gia' noto: un risultato parziale (un artista
	// dedotto da una traccia, senza foto ne' numero di album) non deve cancellare
	// i campi che una lettura completa aveva gia' salvato.
	const known = cached<CEntity>(entity.id, true)
	const defined = Object.fromEntries(Object.entries(entity).filter(([, v]) => v !== undefined))
	getDb()
		.prepare(
			`INSERT INTO entities (id, kind, name, json, updated_at) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json, updated_at = excluded.updated_at`
		)
		.run(entity.id, entity.kind, name, JSON.stringify({ ...known, ...defined }), Date.now())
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

/** In una transazione sola: una playlist aperta porta 100 brani, e ognuno
 *  scritto per conto suo e' un commit su disco. Cercando "fonk" erano un
 *  secondo intero passato a scrivere. */
export function rememberAll(entities: CEntity[]) {
	if (entities.length) transaction(() => entities.forEach(remember))
}

export function cached<T extends CEntity>(id: string, allowStale = false): T | undefined {
	const row = getDb().prepare('SELECT json, updated_at FROM entities WHERE id = ?').get(id) as
		| { json: string; updated_at: number }
		| undefined
	if (!row) return undefined
	if (!allowStale && Date.now() - row.updated_at > param('metadataTtlDays') * 86_400_000) return undefined
	return JSON.parse(row.json) as T
}

/* ---------- letture ---------- */

/** The track with its ReplayGain: lists and search do not carry it, only /track/{id}
 *  (memoised like every Deezer call); once known it stays in the cache. */
export async function getTrackFull(id: string): Promise<CTrack | undefined> {
	const hit = await getTrack(id)
	const parsed = parseId(id)
	if (!hit || (hit.gain !== undefined && hit.bpm !== undefined) || parsed?.kind !== 'track') return hit
	const track = toTrack(await dz<Raw>(`/track/${parsed.deezerId}`))
	remember(track)
	return track
}

export async function getTrack(id: string): Promise<CTrack | undefined> {
	const hit = cached<CTrack>(id)
	if (hit) return hit
	const parsed = parseId(id)
	if (parsed?.kind !== 'track') return cached<CTrack>(id, true)
	const track = toTrack(await dz<Raw>(`/track/${parsed.deezerId}`))
	remember(track)
	return track
}

/** L'ISRC di un brano: le liste di Deezer (ricerca, classifiche) non lo
 *  portano, e allora si chiede il brano intero. */
export async function trackIsrc(id: string): Promise<string | undefined> {
	const t = await getTrack(id)
	if (t?.isrc || !t) return t?.isrc
	const full = toTrack(await dz<Raw>(`/track/${parseId(id)!.deezerId}`))
	remember(full)
	return full.isrc
}

async function playlistTracks(deezerId: string, limit: number): Promise<CTrack[]> {
	const raw = await dz<{ data: Raw[] }>(`/playlist/${deezerId}/tracks?limit=${Math.min(1000, limit)}`)
	const tracks = (raw.data ?? []).map((t, i) => {
		const track = toTrack(t)
		track.track ??= i + 1
		track.disc ??= 1
		return track
	})
	rememberAll(tracks)
	return tracks
}

/** Solo i metadati, follower compresi: 3 KB e ~90 ms, contro i 150-390 KB e
 *  fino a 2,5 s della playlist intera con i suoi 100 brani. */
async function playlistMeta(deezerId: string): Promise<CAlbum> {
	const item = toDzPlaylist(await dz<Raw>(`/playlist/${deezerId}?limit=1`))
	remember(item) // its followers answer the next search without a call
	return item
}

/** Una sola chiamata: da' i metadati della playlist (fan compresi, che la
 *  ricerca non restituisce) e la prima pagina di brani. */
async function playlistDetail(deezerId: string): Promise<{ album: CAlbum; tracks: CTrack[]; complete: boolean }> {
	const raw = await dz<Raw>(`/playlist/${deezerId}`)
	const album = toDzPlaylist(raw)
	const data: Raw[] = raw.tracks?.data ?? []
	const tracks = data.map((t, i) => {
		const track = toTrack(t)
		track.track ??= i + 1
		track.disc ??= 1
		return track
	})
	rememberAll([album, ...tracks])
	return { album, tracks, complete: !(raw.nb_tracks > data.length) }
}

/** Le playlist Deezer passano da qui come album: chi chiama `getAlbum` (dettaglio
 *  album, getMusicDirectory, albumInfo) le sfoglia senza sapere che lo sono. */
export async function getDzPlaylist(id: string): Promise<{ album: CAlbum; tracks: CTrack[] } | undefined> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'playlist') return undefined
	const detail = await playlistDetail(parsed.deezerId)
	// /playlist/{id} tronca la tracklist: le playlist editoriali arrivano a
	// centinaia di brani e senza questa seconda chiamata ne mostreremmo 25.
	if (detail.complete) return { album: detail.album, tracks: detail.tracks }
	return { album: detail.album, tracks: await playlistTracks(parsed.deezerId, detail.album.trackCount ?? 1000) }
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

/** `getArtistTop`, or for the small artists Deezer ranks nothing for, the songs of their
 *  latest releases. Not in `getArtistTop`, which search calls: this one costs more requests. */
export async function artistPopular(id: string, limit = 50): Promise<CTrack[]> {
	const top = await getArtistTop(id, limit)
	if (top.length) return top
	const albums = (await getArtist(id))?.albums ?? []
	const latest = albums.toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, param('artistPopularReleases'))
	const found = await Promise.all(latest.map((a) => getAlbum(a.id).catch(() => undefined)))
	return found
		.flatMap((a) => a?.tracks ?? [])
		.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
		.slice(0, limit)
}

/** The ISRC of the first song of an artist's first releases: what proves who they are elsewhere. */
export async function releaseIsrcs(deezerId: string, count: number): Promise<string[]> {
	// the same path as getArtist, so the artist page pays for it once
	const albums = await dz<{ data?: Raw[] }>(`/artist/${deezerId}/albums?limit=100`)
	const firsts = await Promise.all((albums.data ?? []).slice(0, count).map((a) => dz<{ data?: Raw[] }>(`/album/${a.id}/tracks?limit=1`)))
	return firsts.flatMap((t) => (t.data?.[0]?.isrc ? [String(t.data[0].isrc)] : []))
}

export async function getSimilarArtists(id: string, limit = 20): Promise<CArtist[]> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'artist') return []
	const raw = await dz<{ data: Raw[] }>(`/artist/${parsed.deezerId}/related?limit=${limit}`)
	const artists = (raw.data ?? []).map(toArtist)
	rememberAll(artists)
	return artists
}

export type SearchResult = {
	artists: CArtist[]
	albums: CAlbum[]
	tracks: CTrack[]
	playlists: CAlbum[]
	/** La query descrive un genere o un'atmosfera invece di un nome proprio:
	 *  chi la mostra deve mettere le playlist davanti agli album. */
	theme: boolean
	/** Track ids Spotify found by their lyrics, not their title: yG Music labels them */
	lyricMatches?: string[]
}


/** Forza di un'ipotesi sul *significato* della query: quanto il nome combacia,
 *  moltiplicato per quanto quel nome conta davvero. Moltiplicativa e non a
 *  somma pesata come `score`, perche' qui non stiamo ordinando ma decidendo
 *  che cosa si sta cercando: un artista con 433 ascoltatori che si chiama
 *  esattamente "Fonk" non rende "fonk" una ricerca per nome. */
const strength = (text: number, pop: number) => text * (0.15 + 0.85 * pop)

/** Sopra questa forza il nome ha gia' vinto: nessun tema da verificare. */

/** Sotto questi follower una playlist non e' un punto di riferimento per un
 *  genere, e' l'elenco privato di qualcuno. Serve come soglia assoluta: senza,
 *  cercando "ok computer" vinceva una playlist da 75 follower solo perche' il
 *  resto del campo era ancora piu' debole. Le playlist editoriali di un genere
 *  stanno fra le decine di migliaia e il milione. */

/** Deezer registra anche gli "artisti" che sono l'elenco di chi ha inciso un
 *  pezzo ("Shiva, thasup", "MACHETE, Dani Faiv, J Balvin feat. thasup"). Non
 *  sono artisti e riempivano mezza riga dei risultati. */
const CREDIT_LIST = /,| feat\.? /i

/** Sotto questi follower un artista non e' qualcuno che si cerca, e' una voce
 *  nell'indice: una scheda intitolata "Bohemian Rhapsody" (5.365 follower)
 *  stava sopra i Queen. La curva logaritmica, da sola, in fondo e' generosa:
 *  quei 5.365 valevano gia' meta' del massimo. */
const credibleFans = (fans = 0) => Math.max(0, fans - param('artistMinFans'))

/** Quante playlist si aprono per conoscerne i follower. Sono chiamate in
 *  parallelo: costano una attesa, non sei. */

/** Quanti artisti per ricerca si completano col numero di album. */

/** Le prime playlist restituite da Deezer valgono almeno questo sul testo: il
 *  suo indice conosce sinonimi e traduzioni che il nostro confronto di parole
 *  non vede ("80s Hits" per "anni 80"). Meno di un aggancio lessicale vero,
 *  pero': quando non trova niente Deezer risponde con le playlist piu'
 *  seguite e basta, e cercando "tran tran" una "Chill relax" da mezzo milione
 *  di follower si prendeva la ricerca. */

/* ---------- recupero dei candidati ----------
 * Riordinare non basta: se la risposta giusta non e' fra i candidati, nessun
 * punteggio la fa comparire. Cercando "thazup" Deezer restituisce Ariana
 * Grande e THABITI, e thasup non c'e' proprio. Per questo il recupero fa due
 * passate. */

type Pools = { tracks: Raw[]; albums: Raw[]; artists: Raw[]; playlists: Raw[] }
type Want = { artists: number; albums: number; tracks: number; playlists: number }

const EMPTY_POOLS: Pools = { tracks: [], albums: [], artists: [], playlists: [] }

/** Deezer cerca su un indice Lucene e ne accetta la sintassi: `thazup~` trova
 *  `thasup`. Gli operatori scritti dall'utente vanno tolti prima, perche' una
 *  query malformata non da' errore, da' zero risultati. */
export function fuzzyQuery(q: string): string {
	return q
		.replace(/[+\-!(){}\[\]^"~*?:\\/]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.map((w) => (w.length >= 4 ? `${w}~` : w)) // sotto le 4 lettere il fuzzy pesca a caso
		.join(' ')
}

async function probe(q: string, want: Want): Promise<Pools> {
	// Campione fisso e non legato a quanti risultati servono: se dipendesse da
	// `count`, la pagina 2 si calcolerebbe su candidati diversi dalla pagina 1 e
	// ripeterebbe o salterebbe dei brani. 100 e' il massimo che Deezer concede.
	const at = (path: string, n: number) =>
		n ? dz<{ data: Raw[] }>(`${path}?q=${encodeURIComponent(q)}&limit=100`) : Promise.resolve({ data: [] })
	// Le tracce sono indispensabili (da li' vengono anche artisti e album); le
	// altre sezioni, se Deezer le rifiuta, restano vuote invece di far cadere
	// l'intera ricerca.
	const optional = (p: Promise<{ data: Raw[] }>) => p.catch(() => ({ data: [] as Raw[] }))
	const [tracks, albums, artists, playlists] = await Promise.all([
		at('/search', want.tracks || 20),
		optional(at('/search/album', want.albums)),
		optional(at('/search/artist', want.artists)),
		optional(at('/search/playlist', want.playlists))
	])
	return {
		tracks: tracks.data ?? [],
		albums: albums.data ?? [],
		artists: artists.data ?? [],
		playlists: playlists.data ?? []
	}
}

/** Quanto bene, fra i risultati, qualcuno si *chiama* come la query. Se e'
 *  basso non esiste nessun artista o brano con quel nome: quasi sempre e' un
 *  refuso, ed e' il momento di richiedere in fuzzy. */
function nameEvidence(q: string, pools: Pools): number {
	return Math.max(
		0,
		...pools.artists.map((a) => textScore(q, String(a.name ?? ''))),
		...pools.tracks.flatMap((t) => [
			textScore(q, String(t.title ?? '')),
			textScore(q, String(t.artist?.name ?? '')),
			textScore(q, `${t.artist?.name ?? ''} ${t.title ?? ''}`)
		])
	)
}


/** Unisce due passate tenendo per primo cio' che ha trovato la query esatta. */
function mergePools(exact: Pools, fuzzy: Pools): Pools {
	const join = (a: Raw[], b: Raw[]) => dedupe([...a, ...b], (r) => String(r.id), () => 0)
	return {
		tracks: join(exact.tracks, fuzzy.tracks),
		albums: join(exact.albums, fuzzy.albums),
		artists: join(exact.artists, fuzzy.artists),
		playlists: join(exact.playlists, fuzzy.playlists)
	}
}

/* ---------- passata di frase sul titolo ----------
 * La ricerca a testo libero di Deezer unisce le parole in OR e ordina a modo
 * suo: certi brani, anche famosissimi, non compaiono affatto. Cercando
 * "pensare male" l'originale dei Kolors (rank 331.000) non c'era, e al suo
 * posto uscivano cinque cover e una versione natalizia dal vivo; con
 * `track:"pensare male"` e' il primo risultato.
 *
 * La frase giusta da cercare ce la dicono proprio le cover: un karaoke, una
 * versione al piano o un live portano il titolo esatto dell'originale, che e'
 * l'unica cosa che Deezer non ha restituito. Si prende quindi il titolo del
 * brano piu' somigliante alla query, senza etichetta di versione. */

/** Sotto questa somiglianza il brano migliore non c'entra con la query, e il
 *  suo titolo non e' la frase che si sta cercando. */

const trackText = (t: Raw) => `${t.title || t.title_short || ''} ${t.artist?.name ?? ''} ${t.album?.title ?? ''}`

function titlePhrase(q: string, pools: Pools): string | undefined {
	const typed = norm(q).split(' ').filter(Boolean)
	const best = pools.tracks
		.map((t) => ({ phrase: baseTitle(String(t.title ?? t.title_short ?? '')), s: textScore(q, trackText(t)) }))
		.sort((a, b) => b.s - a.s)[0]
	if (!best || best.s < param('phraseMinText')) return undefined
	const words = best.phrase.split(' ').filter(Boolean)
	// Una parola sola non e' una frase: la ricerca normale la trova gia', e
	// "fonk" o "jazz" non pagano nessuna chiamata in piu'. E dev'essere roba che
	// l'utente ha scritto davvero, se no si va a cercare un'altra canzone.
	if (words.length < 2 || !words.every((w) => typed.some((x) => similar(w, x) >= 0.9))) return undefined
	return words.join(' ')
}

async function phraseProbe(phrase: string): Promise<Pools> {
	const res = await dz<{ data: Raw[] }>(`/search?q=${encodeURIComponent(`track:"${phrase}"`)}&limit=100`).catch(() => ({
		data: [] as Raw[]
	}))
	return { ...EMPTY_POOLS, tracks: res.data ?? [] }
}

/* ---------- il catalogo dell'artista nominato ----------
 * L'altra meta' dello stesso guaio: quando la query nomina un artista e fra i
 * brani trovati non ce n'e' uno suo, Deezer ha risposto male. "kanye west
 * stronger" dava otto imitazioni ("Stronger Kanye West" di Aiden Yoo, karaoke,
 * versioni 8-bit) e nemmeno un brano di Kanye West, che sta tranquillamente
 * fra i suoi piu' ascoltati. Chi sia l'artista lo sappiamo gia' senza
 * chiederlo: e' l'autore degli album trovati, che Deezer indicizza per artista
 * + titolo anche quando sui brani sbaglia. */

function namedArtist(q: string, pools: Pools): Raw | undefined {
	const typed = norm(q).split(' ').filter(Boolean)
	const words = (name: string) => norm(name).split(' ').filter(Boolean)
	const isName = (a: string, b: string) => similar(a, b) >= 0.9
	/** Le parole della query che il nome dice, vuoto se non lo dice tutto. */
	const said = (name: string) => {
		const w = words(name)
		return w.length && w.every((x) => typed.some((y) => isName(x, y))) ? w : []
	}
	const best = [...pools.artists, ...pools.albums.map((a) => a.artist), ...pools.tracks.map((t) => t.artist)]
		.filter((a): a is Raw => !!a?.id)
		.map((a) => ({ a, said: said(String(a.name ?? '')) }))
		.filter((x) => x.said.length)
		.sort((x, y) => y.said.length - x.said.length)[0]
	// se la query e' solo il suo nome la ricerca normale basta gia'
	if (!best || best.said.length >= typed.length) return undefined
	// il resto della query e' il titolo: se un suo brano si chiama cosi', Deezer
	// ha risposto bene. Averne uno qualsiasi non basta: cercando "kanye west
	// stronger" arrivava "Blood On The Leaves", e "Stronger" no.
	const title = typed.filter((w) => !best.said.some((x) => isName(x, w))).join(' ')
	const his = (t: Raw) => String(t.artist?.id) === String(best.a.id)
	if (pools.tracks.some((t) => his(t) && coverage(title, String(t.title ?? '')) === 1)) return undefined
	return best.a
}

/** I suoi brani piu' ascoltati. Non `/search?q=nome`, che e' la stessa ricerca
 *  che ha appena fallito: per Kanye West restituisce cento brani senza
 *  "Stronger" dentro. */
async function artistProbe(artist: Raw): Promise<Pools> {
	const res = await dz<{ data: Raw[] }>(`/artist/${artist.id}/top?limit=100`).catch(() => ({ data: [] as Raw[] }))
	return { ...EMPTY_POOLS, tracks: res.data ?? [] }
}

/* ---------- credibilita' di chi firma l'incisione ----------
 * Il `rank` di Deezer misura la singola incisione, non chi la firma, e l'indice
 * e' pieno di riedizioni sconosciute che sull'originale la spuntano: "Imagine"
 * di Carbonne (142.000 fan) ha rank 938.012 contro gli 892.730 di John Lennon
 * (2,6 milioni), e cercando "nuvole bianche" il primo era un pianista con 984
 * fan davanti a Einaudi. I follower dell'artista non sostituiscono il rank
 * (per "imagine" Ariana Grande ha 13 milioni di fan e non e' la risposta): lo
 * moderano. */

/** Fra quanti brani si guarda chi sono gli autori da verificare. */

/** Quanti se ne chiedono a Deezer, quando non li sappiamo gia'. In parallelo:
 *  costano un'attesa, non otto. */

/** Chi non e' stato verificato (i follower si chiedono solo per i primi) vale
 *  come un artista di medio seguito: con 1 non essere verificati sarebbe un
 *  vantaggio, e bastava stare sotto ai primi dodici per battere chi era stato
 *  guardato davvero. E anche chi ha pochissimi follower conserva un fondo, se
 *  no il `rank` non conterebbe piu' niente. */

async function artistFans(deezerIds: string[], pools: Pools): Promise<Map<string, number>> {
	const fans = new Map<string, number>()
	// la ricerca per artista li porta gia': quelli sono gratis
	for (const a of pools.artists) if (typeof a.nb_fan === 'number') fans.set(String(a.id), a.nb_fan)
	const missing = deezerIds.filter((id) => {
		if (fans.has(id)) return false
		// anche scaduta: il seguito di un artista non cambia in una settimana, e
		// una chiamata in meno vale piu' di un dato fresco
		const hit = cached<CArtist>(artistId(id), true)
		if (hit?.popularity === undefined) return true
		fans.set(id, hit.popularity)
		return false
	})
	await Promise.all(
		missing.slice(0, param('fansCalls')).map(async (id) => {
			const raw = await dz<Raw>(`/artist/${id}`).catch(() => undefined)
			if (!raw) return
			const artist = toArtist(raw)
			remember(artist)
			fans.set(id, artist.popularity ?? 0)
		})
	)
	return fans
}

/** Quanto credere al `rank` di questa incisione: chi la firma ha un seguito
 *  vero? ed e' un'incisione o l'imitazione di un'altra? */
function credibility(q: string, track: CTrack, fans: Map<string, number>): number {
	const known = fans.get(track.artistId.slice(3))
	const real = known === undefined ? param('unknownFans') : param('fansFloor') + (1 - param('fansFloor')) * popularity(known, param('artistPopCeiling'))
	return real * (imitation(track.title) && !imitation(q) ? 0.5 : 1)
}

/* ---------- una frase di testo ----------
 * Deezer non indicizza i testi. Cercando "is this the real life is this just
 * fantasy" non restituisce niente, e "hello darkness my old friend" da' cinque
 * cover intitolate proprio cosi' invece di "The Sound of Silence". Il catalogo
 * di Apple i testi li indicizza, e si interroga senza chiave: quando la query
 * e' una frase e da Deezer non e' uscito niente di credibile, gli si chiede di
 * che canzone si tratta e quella canzone la si cerca su Deezer, dove sta la
 * musica. E' un ripiego: non parte mai se la ricerca normale ha risposto. */

/** Sotto questo punteggio il primo risultato non e' una risposta: e' un
 *  omonimo o una cover che si chiama come la frase cercata. */

/** Sotto queste parole e' un titolo o un nome, non una frase. */

/** E' un ripiego e sta in mezzo a una ricerca: se tarda, si risponde senza. */

async function lyricProbe(q: string): Promise<string | undefined> {
	const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=1`
	const cancelled = cancellation.getStore()
	const signal = AbortSignal.any([AbortSignal.timeout(param('lyricProbeTimeoutMs')), ...(cancelled ? [cancelled] : [])])
	const res = await fetch(url, { signal })
		.then((r) => r.json() as Promise<{ results?: { trackName?: string; artistName?: string }[] }>)
		.catch(() => undefined)
	const hit = res?.results?.[0]
	if (!hit?.trackName || !hit.artistName) return undefined
	return `${hit.artistName} ${hit.trackName}`
}

/* ---------- ancora: un artista vero dentro la query ----------
 * Deezer cerca in OR: quando non trova brani con tutte le parole restituisce
 * quelli che ne hanno una, e non sempre la parola giusta. "cuola thasup" (una
 * lettera persa) dava solo brani con "Chola" nel titolo, e nessuna canzone di
 * thasup. Se una parola della query e' il nome di un artista con un seguito
 * vero, e' quella a dare senso alla ricerca: si aggiungono i suoi brani piu'
 * ascoltati, e restano solo i risultati che lo nominano. */


type Anchor = { word: string; pools: Pools }

async function findAnchor(q: string): Promise<Anchor | undefined> {
	const words = [...new Set(norm(q).split(' '))].filter((w) => w.length >= 4).slice(0, 4)
	if (words.length < 2) return undefined // con una parola sola la ricerca normale basta gia'
	const found = await Promise.all(
		words.map(async (word) => {
			const res = await dz<{ data: Raw[] }>(`/search/artist?q=${encodeURIComponent(word)}&limit=5`).catch(() => ({
				data: [] as Raw[]
			}))
			const artist = (res.data ?? []).find(
				(a) => similar(word, norm(String(a.name ?? ''))) >= 0.9 && (a.nb_fan ?? 0) >= param('anchorMinFans')
			)
			return artist ? { word, artist } : undefined
		})
	)
	const best = found.filter((f) => !!f).sort((a, b) => (b.artist.nb_fan ?? 0) - (a.artist.nb_fan ?? 0))[0]
	if (!best) return undefined
	// il catalogo si prende cercando il solo nome: /artist/{id}/top per thasup
	// restituisce 3 brani, la ricerca per nome 48
	const own = await dz<{ data: Raw[] }>(`/search?q=${encodeURIComponent(best.word)}&limit=100`).catch(() => ({
		data: [] as Raw[]
	}))
	return { word: best.word, pools: { ...EMPTY_POOLS, tracks: own.data ?? [], artists: [best.artist] } }
}

/** Quanto conta, per un artista o un album, stare dietro a una traccia che
 *  risponde bene alla query. Solo lo smorzamento per *posizione*: chi sta in
 *  cima alle tracce sta in cima anche agli artisti, e chi e' ventesimo pesa
 *  meno ma non zero.
 *
 *  Il valore va poi moltiplicato per il punteggio della traccia, cosi' l'indizio
 *  vale quanto vale la traccia che lo porta e resta sulla stessa scala di tutto
 *  il resto. Se pesasse solo la posizione, una canzone oscura intitolata come la
 *  query trascinerebbe in testa il suo autore e il suo album (era "abbey road"
 *  che restituiva "Home Cooking" di DJ Yoda). */

/** Un artista o un album che arriva da una traccia e' un indizio di seconda
 *  mano: la query nominava la canzone, non lui. Deve poter vincere ("bohemian
 *  rhapsody" -> Queen, e il suo album, che nessuno ha cercato per nome), ma
 *  cede a chi e' nominato direttamente: "the wekend" dava Michael Gray (autore
 *  di "The Weekend") sopra The Weeknd, e "santana" apriva con "Taxi 5" di
 *  Alonzo, che contiene una canzone intitolata "Santana", davanti a
 *  "Supernatural". */
export const evidence = (position: number) =>
	1 - (1 - param('evidenceFloor')) * Math.min(1, position / param('evidenceDepth'))

/** Due risultati sono la stessa canzone quando hanno lo stesso autore e lo
 *  stesso titolo a meno dell'etichetta di versione: fra "Pensare Male" e
 *  "Pensare Male (Live @ San Siro 2025)" di ELODIE ne resta una, la piu'
 *  ascoltata. */
export const songKey = (t: { artist: string; title: string }) => `${norm(t.artist)}|${baseTitle(t.title)}`

/** Fra le edizioni della stessa canzone vince quella senza etichetta, e solo a
 *  pari titolo la piu' ascoltata: cercando "nuvole bianche" la piu' ascoltata
 *  di Einaudi e' "Nuvole Bianche (Reimagined by Mercan Dede)", che non e'
 *  quella che si sta cercando. Se l'etichetta ce l'hanno tutte ("Hey Jude
 *  (Remastered 2015)") vince di nuovo la piu' ascoltata. */
const edition = (t: CTrack) => (t.popularity ?? 0) + (baseTitle(t.title) === norm(t.title) ? 1e6 : 0)

/** ...e si tiene la popolarita' migliore del gruppo: e' una canzone sola, e
 *  ogni edizione ne misura una fetta. Senza, scegliere l'edizione dal titolo
 *  nudo faceva sparire Einaudi: la sua "Nuvole Bianche" ha rank 255.132, quella
 *  reinterpretata 405.130, e col rank piu' basso perdeva contro le cover. */
export function collapseEditions(tracks: CTrack[]): CTrack[] {
	const best = new Map<string, CTrack>()
	for (const track of tracks) {
		const key = songKey(track)
		const prev = best.get(key)
		if (!prev) {
			best.set(key, track)
			continue
		}
		const keep = edition(track) > edition(prev) ? track : prev
		best.set(key, { ...keep, popularity: Math.max(track.popularity ?? 0, prev.popularity ?? 0) })
	}
	return [...best.values()]
}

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

const NEVER = new AbortController().signal

/** Ricerca su tutto Deezer. Con `signal` la si puo' annullare: chi digita
 *  lettera per lettera manda una ricerca ogni poche centinaia di millisecondi,
 *  e senza annullare quelle superate esauriscono la quota di Deezer proprio
 *  prima dell'ultima, l'unica che interessa (che aspettava ~5 s). */
export async function search(
	query: string,
	limits: { artists?: number; albums?: number; tracks?: number; playlists?: number } = {},
	signal: AbortSignal = NEVER,
	/** false for lookups that are not someone searching (getLyrics by name): Deezer's best match, no Spotify */
	spotify = true
): Promise<SearchResult> {
	const result = await cancellation.run(signal, async () => {
		// only tracks follow Spotify: a search for artists alone does not ask it
		const asked = spotify && (limits.tracks ?? 40) > 0 ? spotifySearch(query, signal) : undefined
		const deezer = await runSearch(query, limits)
		const led = await asked
		return led ? spotifyLed(led, deezer, limits) : deezer
	})
	// le chiamate annullate a meta' finiscono come sezioni vuote: il risultato
	// di una ricerca superata non va restituito come se fosse completo
	signal.throwIfAborted()
	return result
}

/** Spotify decides the order (owner 12/12/2026): its tracks first, each one the
 *  same song on Deezer (primary artist + title without version labels), looked
 *  up on Deezer when our search did not bring it ("tadc": The Amazing Digital
 *  Circus' theme, which Deezer's text search misses); then the rest of ours.
 *  Artists and albums keep ours: Spotify lists first whatever is *called* like
 *  the query ("bohemian rapsody" gave an artist named "Bohemian Rhapsody"
 *  above Queen), which our ranking already demotes.
 *  Spotify's order exactly, songs found in their lyrics included where it puts
 *  them, marked in `lyricMatches` (owner 12/12/2026: "like Spotify, literally,
 *  which writes Lyrics match").
 *  Not for genres and moods: there the theme playlist's tracks lead, and
 *  Spotify's are only titles containing the word ("lofi"). */
export async function spotifyLed(sp: SpotifySearch, dz: SearchResult, limits: { tracks?: number }): Promise<SearchResult> {
	if (dz.theme) return dz
	const ours = new Map(dz.tracks.map((t) => [songKey(t), t]))
	const seen = new Set<string>()
	const theirs = sp.tracks
		.map((t) => ({ t, key: `${norm(t.artist)}|${titleKey(t.title)}` }))
		.filter(({ key }) => !seen.has(key) && !!seen.add(key))
	const missing = theirs.filter(({ key }) => !ours.has(key)).slice(0, param('spotifySearchFetch'))
	const found = await Promise.all(missing.map(({ t, key }) => deezerTrack(t, key).catch(() => undefined)))
	found.forEach((t, i) => t && ours.set(missing[i]!.key, t))
	const led = theirs.map(({ t, key }) => ({ t, track: ours.get(key) })).filter((x): x is { t: (typeof theirs)[number]['t']; track: CTrack } => !!x.track)
	const ids = new Set<string>()
	const tracks = [...led.map((x) => x.track), ...dz.tracks].filter((t) => !ids.has(t.id) && !!ids.add(t.id)).slice(0, limits.tracks ?? 40)
	return { ...dz, tracks, lyricMatches: led.filter((x) => x.t.lyrics).map((x) => x.track.id) }
}

/** The Deezer recording of a Spotify track: same primary artist and title, the
 *  closest in length (a live take or a radio edit is another recording). */
async function deezerTrack(t: SpotifySearch['tracks'][number], key: string): Promise<CTrack | undefined> {
	const quote = (x: string) => `"${x.replace(/["\\]/g, ' ')}"`
	const title = t.title.replace(/\s+[-–]\s.*$/, '')
	const raw = await dz<{ data?: Raw[] }>(`/search/track?q=${encodeURIComponent(`artist:${quote(t.artist)} track:${quote(title)}`)}&limit=10`)
	const near = (c: CTrack) => (t.durationMs ? Math.abs(c.duration * 1000 - t.durationMs) : 0)
	const hit = (raw.data ?? [])
		.map((r) => toTrack(r))
		.filter((c) => songKey(c) === key)
		.sort((a, b) => near(a) - near(b))[0]
	if (hit) rememberAll([hit])
	return hit
}

async function runSearch(
	query: string,
	limits: { artists?: number; albums?: number; tracks?: number; playlists?: number },
	/** La sonda sui testi rientra qui con la canzone che ha riconosciuto: da li'
	 *  non si riparte, se no si rimbalza fra i due cataloghi. */
	allowLyric = true
): Promise<SearchResult> {
	const q = query.trim()
	if (!q) return { artists: [], albums: [], tracks: [], playlists: [], theme: false }
	const want = {
		artists: limits.artists ?? 10,
		albums: limits.albums ?? 20,
		tracks: limits.tracks ?? 40,
		playlists: limits.playlists ?? 10
	}

	// Passata esatta. Se nessuno *si chiama* come la query, la query ha un
	// refuso: si ripete in fuzzy e i candidati si uniscono. Il fuzzy non
	// sostituisce mai l'esatto, perche' da solo peggiora le query giuste
	// ("queen~" tira su Eva ed Ebony prima dei Queen): a scegliere e' il
	// punteggio, che ora sa leggere anche i nomi storpiati.
	let pools = await probe(q, want)
	if (nameEvidence(q, pools) < param('weakName')) {
		const fq = fuzzyQuery(q)
		if (fq && fq !== q) pools = mergePools(pools, await probe(fq, want).catch(() => EMPTY_POOLS))
	}
	if (want.tracks) {
		const phrase = titlePhrase(q, pools)
		if (phrase) pools = mergePools(pools, await phraseProbe(phrase))
		const artist = namedArtist(q, pools)
		if (artist) pools = mergePools(pools, await artistProbe(artist))
	}

	/* Un risultato entra se ritrova i 2/3 delle parole cercate: toglie il rumore.
	 * Se nessun candidato ci arriva, si cerca un'ancora; se c'e', la soglia
	 * scende a quanto copre il migliore ma ogni risultato deve nominare
	 * l'artista ancora. Senza ancora e senza candidati buoni, meglio poco che
	 * rumore. */
	const albumText = (a: Raw) => `${a.artist?.name ?? ''} ${a.title ?? ''}`
	const bestCoverage = () =>
		Math.max(
			0,
			...pools.tracks.map((t) => coverage(q, trackText(t))),
			...pools.artists.map((a) => coverage(q, String(a.name ?? ''))),
			...pools.albums.map((a) => coverage(q, albumText(a)))
		)
	let bar = param('minCoverage')
	let anchorWord: string | undefined
	if (bestCoverage() < param('minCoverage')) {
		const anchor = await findAnchor(q)
		if (anchor) {
			pools = mergePools(anchor.pools, pools)
			anchorWord = anchor.word
			bar = Math.min(param('minCoverage'), bestCoverage())
		}
	}
	const explains = (target: string) =>
		bar > 0 && coverage(q, target) >= bar && (!anchorWord || coverage(anchorWord, target) === 1)

	// --- tracce: la stessa canzone torna su piu' pubblicazioni, ne resta una ---
	const candidates = collapseEditions(pools.tracks.filter((t) => explains(trackText(t))).map((t) => toTrack(t)))
	const rate = (item: CTrack, fans: Map<string, number>) => ({
		item,
		s: score(q, {
			// il punteggio guarda la canzone, non l'edizione: "Let It Be
			// (Remastered 2009)" e' la versione piu' ascoltata dei Beatles, e
			// con l'etichetta nel confronto perdeva contro una cover
			// intitolata "Let It Be" e basta
			title: baseTitle(item.title),
			artist: item.artist,
			popularity: item.popularity,
			popularityCeiling: param('trackPopCeiling'),
			popularityCurve: 'linear',
			credibility: credibility(q, item, fans)
		})
	})
	// Due passate: la prima, senza follower, serve solo a scegliere di quali
	// autori chiederli (sono chiamate, e non se ne fanno ottanta).
	const byOrder = (a: { s: number }, b: { s: number }) => b.s - a.s
	const NO_FANS = new Map<string, number>()
	const shortlist = candidates.map((item) => rate(item, NO_FANS)).sort(byOrder)
	const fans = await artistFans(
		[...new Set(shortlist.slice(0, param('fansDepth')).map((x) => x.item.artistId.slice(3)).filter(Boolean))],
		pools
	)
	const scoredTracks = shortlist.map((x) => rate(x.item, fans)).sort(byOrder)
	const tracks = scoredTracks.map((x) => x.item)
	const topEvidence = scoredTracks.slice(0, param('evidenceDepth'))

	// --- artisti ---
	const artists = collector<CArtist>((a) => (a.cover ? 2 : 0) + (a.albumCount ? 1 : 0))
	// Chi non spiega la query da solo ("Queen" per "queen bohemian rhapsody")
	// rientra comunque come autore di una traccia che la spiega.
	for (const raw of pools.artists) {
		const artist = toArtist(raw)
		if (!explains(artist.name)) continue
		artists.offer(
			artist,
			score(q, {
				title: artist.name,
				popularity: credibleFans(artist.popularity),
				popularityCeiling: param('artistPopCeiling')
			}) *
				(CREDIT_LIST.test(artist.name) ? param('creditListPenalty') : 1)
		)
	}
	// Nei risultati dei brani l'artista arriva gia' con la foto: la si tiene,
	// cosi' un artista dedotto non ha bisogno di una chiamata per averla.
	const rawArtists = new Map(pools.tracks.filter((t) => t.artist?.id).map((t) => [artistId(t.artist.id), t.artist as Raw]))
	topEvidence.forEach(({ item: track, s }, position) => {
		if (!track.artistId) return
		const raw = rawArtists.get(track.artistId)
		artists.offer(
			raw ? toArtist(raw) : { id: track.artistId, kind: 'artist', deezerId: track.artistId.slice(3), name: track.artist },
			s * evidence(position) * param('secondHand')
		)
	})

	// --- album ---
	const albums = collector<CAlbum>((a) => (a.trackCount ? 2 : 0) + (a.year ? 1 : 0))
	pools.albums.forEach((raw, position) => {
		const album = toAlbum(raw)
		if (!explains(albumText(raw))) return
		// /search/album non restituisce nessun campo di popolarita\u0027: qui conta
		// solo il testo, ed e\u0027 il motivo per cui da solo fa vincere le cover.
		// Il nome dell'artista da solo vale quanto vale per un brano: cercando
		// "santana" i suoi dischi devono battere "Taxi 5", che era primo perche'
		// contiene una canzone intitolata "Santana".
		const text = Math.max(
			textScore(q, album.name),
			textScore(q, `${album.artist} ${album.name}`),
			textScore(q, album.artist) * 0.85
		)
		albums.offer(album, 0.7 * text + 0.3 * byDeezerOrder(position))
	})
	topEvidence.forEach(({ item: track, s }, position) => {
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
			s * evidence(position) * param('secondHand')
		)
	})

	/* --- intento: nome proprio o tema? ---
	 * Quanto vale l'ipotesi "la query e' un nome" contro l'ipotesi "la query e'
	 * un genere". "fonk" combacia con un artista che si chiama esattamente Fonk
	 * — e ha 433 ascoltatori — e con playlist phonk seguitissime: e' un genere,
	 * e allora le canzoni giuste non sono quelle che si *chiamano* fonk (i Fonky
	 * Family) ma quelle che *sono* fonk, cioe' il contenuto della playlist.
	 * "sfera ebasta" invece nomina qualcuno di reale, e li' non si tocca niente. */
	const nameStrength = Math.max(
		0,
		// stessa fiducia nelle prime scelte di Deezer che diamo alle playlist, se
		// no "100% Depeche Mode" batteva i Depeche Mode cercati come "dephe mode"
		...pools.artists.map((a, position) =>
			strength(
				Math.max(textScore(q, String(a.name ?? '')), position < param('deezerTrusted') ? param('deezerTrustedText') : 0),
				popularity(a.nb_fan, param('artistPopCeiling'))
			)
		),
		...topEvidence.map(({ item }) =>
			strength(
				Math.max(textScore(q, baseTitle(item.title)), textScore(q, `${item.artist} ${baseTitle(item.title)}`)),
				popularity(item.popularity, param('trackPopCeiling'), 'linear')
			)
		)
	)

	/* --- playlist ---
	 * I risultati di ricerca non portano i follower, ed e' l'unico dato che
	 * distingue il punto di riferimento di un genere dall'elenco privato di
	 * qualcuno: due playlist intitolate "Relax" sono indistinguibili finche' non
	 * si guarda quanta gente le segue. Quando la query potrebbe essere un tema le
	 * prime in ordine Deezer si aprono davvero, in parallelo (una attesa sola).
	 * Quando un nome forte ha gia' vinto le playlist sono una riga secondaria:
	 * bastano titolo e ordine Deezer, e la ricerca non paga le sei chiamate. */
	// Deezer ha un indice che conosce sinonimi e traduzioni: per "anni 80" mette
	// in cima "80s Hits" (240.000 follower), che col nostro confronto di parole
	// vale zero. Alle sue prime scelte riconosciamo una pertinenza di base.
	const deezerText = (position: number) => (position < param('deezerTrusted') ? param('deezerTrustedText') : 0)
	const openable = pools.playlists
		.map((raw, position) => ({ raw, position }))
		.filter(({ raw, position }) => raw.nb_tracks > 0 && (position < param('deezerTrusted') || explains(String(raw.title ?? ''))))
	const probes = want.playlists && nameStrength < param('strongName') ? param('playlistProbes') : 0
	// Gli artisti da mostrare si completano (foto, numero di album) mentre si
	// aprono le playlist: sono attese indipendenti, in fila si sommavano.
	const topArtists = dedupe(artists.ranked(), (c) => norm(c.item.name), (c) => c.relevance)
		.sort((a, b) => b.relevance - a.relevance)
		.slice(0, want.artists)
		.map((c) => c.item)
	// Solo i primi: sono quelli che i client mostrano in alto, e ogni chiamata
	// in piu' avvicina la quota di Deezer (~50 ogni 5 s), che chi digita
	// lettera per lettera raggiunge presto. Gli altri hanno gia' la foto.
	const completedArtists = Promise.all(topArtists.map((a, i) => (i < param('completeArtists') ? completeArtist(a) : a)))
	const opened = await Promise.all(
		openable.slice(0, probes).map(async ({ raw, position }) => {
			// followers of a big playlist move slowly: an old count is as good for
			// telling a genre's reference from a private list, and costs no call
			// (typing "calcutta paracetamolo" opened 22 playlists)
			const known = cached<CAlbum>(dzPlaylistId(raw.id), true)
			const item = known?.popularity !== undefined ? known : await playlistMeta(String(raw.id)).catch(() => undefined)
			if (!item) return undefined
			const text = Math.max(textScore(q, item.name), deezerText(position))
			const fans = item.popularity ?? 0
			return { item, opened: true, text, fans, s: param('textWeight') * text + (1 - param('textWeight')) * popularity(fans, param('playlistPopCeiling')) }
		})
	)
	const scoredPlaylists = [
		...opened.filter((x) => !!x),
		...openable.slice(probes).map(({ raw, position }, i) => {
			const item = toDzPlaylist(raw)
			const text = Math.max(textScore(q, item.name), deezerText(position))
			return { item, opened: false, text, fans: 0, s: 0.7 * text + 0.3 * byDeezerOrder(probes + i) }
		})
	].sort((a, b) => b.s - a.s)
	const dzPlaylists = dedupe(scoredPlaylists, (c) => norm(c.item.name), (c) => c.s)
		.sort((a, b) => b.s - a.s)
		.slice(0, want.playlists)
		.map((x) => x.item)

	let topTracks = tracks.slice(0, want.tracks)
	const best = scoredPlaylists
		.filter((c) => c.opened && c.fans >= param('themeMinFans') && c.text >= 0.45)
		.map((c) => ({ c, s: strength(c.text, popularity(c.fans, param('playlistPopCeiling'))) }))
		.sort((a, b) => b.s - a.s)[0]
	const theme = !!best && best.s > nameStrength
	if (process.env.DBG) console.error('DBG', q, 'nameStrength', nameStrength.toFixed(3), 'best', best?.s.toFixed(3), best?.c.item.name, 'text', best?.c.text.toFixed(3), 'fans', best?.c.fans)
	// i brani servono solo della playlist che ha vinto, e solo se la query e' un tema
	const seed = theme && best && want.tracks ? await playlistTracks(best.c.item.deezerId, want.tracks).catch(() => []) : []
	if (seed.length)
		topTracks = collapseEditions([...seed, ...topTracks]).slice(0, want.tracks)

	// Niente di credibile e una query lunga: puo' essere un verso. Si chiede di
	// che canzone e' e la si cerca qui, con tutto il resto del ranking.
	if (allowLyric && want.tracks && (scoredTracks[0]?.s ?? 0) < param('lyricWeak') && norm(q).split(' ').length >= param('lyricWords')) {
		const song = await lyricProbe(q)
		const found = song
			? await runSearch(song, { tracks: 3, artists: 0, albums: 0, playlists: 0 }, false).catch(() => undefined)
			: undefined
		if (found?.tracks.length) topTracks = collapseEditions([...found.tracks, ...topTracks]).slice(0, want.tracks)
	}

	const songKeys = new Set(topTracks.map(songKey))
	// Edizioni diverse dello stesso album (remaster, deluxe, ristampe) collassano.
	const result: SearchResult = {
		tracks: topTracks,
		playlists: dzPlaylists,
		theme,
		artists: await completedArtists,
		// Un singolo ("scuol4", un brano solo) che ha lo stesso titolo di un brano
		// gia' fra i risultati e' un doppione, e il brano vale di piu': si
		// riproduce subito, e dall'album ci si arriva comunque. Un album vero con
		// la traccia omonima ("Thriller") ha piu' di due brani e resta.
		albums: dedupe(albums.ranked(), (c) => `${norm(c.item.name)}|${norm(c.item.artist)}`, (c) => c.relevance)
			.filter((c) => !(c.item.trackCount !== undefined && c.item.trackCount <= 2 && songKeys.has(songKey({ artist: c.item.artist, title: c.item.name }))))
			.sort((a, b) => b.relevance - a.relevance)
			.slice(0, want.albums)
			.map((c) => c.item)
	}
	rememberAll([...result.tracks, ...result.albums, ...result.artists, ...result.playlists])
	return result
}

/** Un artista dedotto da una traccia ha solo id e nome: senza foto il client
 *  mostra un'immagine rotta, senza numero di album scrive "0 album". E
 *  salvato cosi' in cache sovrascriverebbe i dati completi gia' presenti. Si
 *  completa dalla cache se c'e', altrimenti con una chiamata: solo la prima
 *  volta che l'artista compare, poi resta in cache. */
async function completeArtist(a: CArtist): Promise<CArtist> {
	if (a.cover && a.albumCount !== undefined) return a
	// even stale: a photo and an album count are fine a few weeks old
	const hit = cached<CArtist>(a.id, true)
	if (hit?.cover && hit.albumCount !== undefined) return hit
	try {
		return toArtist(await dz<Raw>(`/artist/${a.deezerId}`))
	} catch {
		return { ...a, cover: a.cover ?? hit?.cover, albumCount: a.albumCount ?? hit?.albumCount }
	}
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

/** Ids someone's data points to: listens, favourites, playlists, queues, charts (a song matched
 *  once may enter one again), weekly mixes. */
function idsInUse(): Set<string> {
	const rows = getDb().prepare(
		`SELECT entity_id AS id FROM listens UNION SELECT entity_id FROM plays UNION SELECT entity_id FROM stars
		 UNION SELECT entity_id FROM ratings UNION SELECT entity_id FROM playlist_tracks
		 UNION SELECT entity_id FROM hidden UNION SELECT 'tr-' || track FROM download_log
		 UNION SELECT deezer_id FROM spotify_tracks WHERE deezer_id IS NOT NULL`
	).all() as { id: string }[]
	const lists = getDb().prepare(
		`SELECT tracks AS text FROM charts UNION ALL SELECT value FROM user_prefs
		 UNION ALL SELECT DISTINCT context_id FROM hidden
		 UNION ALL SELECT value FROM settings WHERE key LIKE 'playqueue:%'`
	).all() as { text: string }[]
	return new Set([...rows.map((r) => r.id), ...lists.flatMap((l) => l.text.match(/\b(?:tr|al|ar|dp)-\d+/g) ?? [])])
}

const KINDS = ['track', 'album', 'artist'] as const

/** Every search and page opened leaves its songs, albums and artists here for good (360,000 on
 *  15/12/2026, most of the database). The ones nobody uses and not read from Deezer again for
 *  `entitiesKeepDays` go; asked again, they come back from Deezer. The album and the artists of
 *  what stays, stay too: the library is built from them. In small steps, the music never waits. */
export async function pruneEntities(now = Date.now(), batch = 500): Promise<number> {
	const days = param('entitiesKeepDays')
	if (!days) return 0
	const old = now - days * 86_400_000
	const keep = new Set<string>()
	const last = { track: 0, album: 0, artist: 0 }
	let removed = 0
	let used = new Set<string>()
	let seen = -1
	const writes = () => (getDb().prepare('SELECT total_changes() AS n').get() as { n: number }).n
	const step = (kind: (typeof KINDS)[number]) => {
		const rows = getDb()
			.prepare('SELECT rowid AS n, json, updated_at AS at FROM entities WHERE rowid > ? AND +kind = ? ORDER BY rowid LIMIT ?')
			.all(last[kind], kind, batch) as { n: number; json: string; at: number }[]
		if (!rows.length) return false
		last[kind] = rows.at(-1)!.n
		// read again only if someone wrote since the last step: a song just starred must stay
		if (writes() !== seen) used = idsInUse()
		const del = getDb().prepare('DELETE FROM entities WHERE rowid = ?')
		transaction(() => {
			for (const r of rows) {
				const e = JSON.parse(r.json) as Partial<CTrack>
				if (r.at >= old || used.has(e.id!) || keep.has(e.id!)) {
					for (const id of [e.albumId, e.artistId, ...(e.artists ?? []).map((a) => a.id)]) if (id) keep.add(id)
				} else {
					del.run(r.n)
					removed++
				}
			}
		})
		seen = writes()
		return true
	}
	for (const [i, kind] of KINDS.entries())
		do {
			await new Promise((r) => setTimeout(r, 10))
			// saved while this was waiting: their albums and artists stay
			for (const before of KINDS.slice(0, i)) while (step(before));
		} while (step(kind))
	setSetting('entitiesPruned', JSON.stringify({ at: now, removed }))
	return removed
}

/* ---------- generi ----------
 * Non abbiamo tag sui file: i generi sono quelli di Deezer, e la navigazione
 * per genere usa le sue classifiche. Senza questo, la sezione Generi di un
 * client resta vuota, perche' ne' /search ne' /track restituiscono un genere. */

let genreCache: { list: { id: string; name: string }[]; at: number } | undefined

export async function genres(): Promise<{ id: string; name: string }[]> {
	if (genreCache && Date.now() - genreCache.at < param('metadataTtlDays') * 86_400_000) return genreCache.list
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

/** Deezer's editorial playlists of a genre, like Spotify's genre pages (owner, 08/10/2026):
 *  the genre album chart is near empty (2 albums for Rap). */
export async function playlistsByGenre(genre: string, limit: number): Promise<CAlbum[]> {
	const id = await genreId(genre)
	if (!id) return []
	const raw = await dz<{ data: Raw[] }>(`/chart/${id}/playlists?limit=${Math.min(100, limit)}`)
	const lists = (raw.data ?? []).map(toDzPlaylist)
	rememberAll(lists)
	return lists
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

/** Completa i brani con tutti i loro artisti, prima di mandarli a un client:
 *  dalla cache quando li conosciamo gia', da Deezer in blocco per gli altri
 *  (una chiamata ogni 100 brani). Se Deezer non risponde resta l'artista
 *  principale: e' un'informazione in piu', non deve mai far fallire la
 *  risposta. */
export async function withArtists<T extends CTrack>(tracks: T[]): Promise<T[]> {
	const missing: T[] = []
	for (const t of tracks) {
		if (t.artists) continue
		const known = cached<CTrack>(t.id, true)?.artists
		if (known) t.artists = known
		else missing.push(t)
	}
	if (!missing.length) return tracks
	const found = await trackArtists([...new Set(missing.map((t) => t.deezerId))]).catch(() => new Map())
	const learned: CTrack[] = []
	for (const t of missing) {
		const list = found.get(t.deezerId)
		if (!list) continue
		t.artists = list.map((a: { id: string; name: string }) => ({ id: artistId(a.id), name: a.name }))
		learned.push(t)
	}
	rememberAll(learned)
	return tracks
}

/* ---------- Track Mix ----------
 * Il "mix del brano" di Deezer: ~80 brani che chi ascolta quello ascolta anche
 * (collaborative filtering, come i consigli di Spotify). L'API pubblica non ce
 * l'ha: sta sul gateway del sito, che risponde anche a un ospite senza account,
 * quindi gli account lucida restano allo streaming. La sessione ospite (token
 * e cookie) si tiene e si rifa' quando Deezer la rifiuta. */

const GW = 'https://www.deezer.com/ajax/gw-light.php'
let guest: { token: string; cookie: string } | undefined

async function gwGuest<T>(method: string, body: unknown, retry = true): Promise<T> {
	const url = (m: string, token: string) =>
		`${GW}?${new URLSearchParams({ method: m, input: '3', api_version: '1.0', api_token: token, cid: String(Math.floor(Math.random() * 1e9)) })}`
	if (!guest) {
		const res = await fetch(url('deezer.getUserData', ''), { method: 'POST', body: '{}' })
		const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
		const token = ((await res.json()) as { results?: { checkForm?: string } }).results?.checkForm
		if (!token) throw new Error('Deezer: nessuna sessione ospite')
		guest = { token, cookie }
	}
	const res = await fetch(url(method, guest.token), { method: 'POST', headers: { cookie: guest.cookie }, body: JSON.stringify(body) })
	const json = (await res.json()) as { error?: unknown; results?: T }
	const failed = json.error && !(Array.isArray(json.error) && !json.error.length)
	if (failed || json.results === undefined) {
		guest = undefined
		if (retry) return gwGuest(method, body, false)
		throw new Error(`Deezer gw ${method}: ${JSON.stringify(json.error)}`)
	}
	return json.results
}

/** Un brano come lo da' il gateway (SNG_ID, ART_NAME, ...). Niente genere:
 *  GENRE_ID e' un sottogenere interno, non uno di quelli di /genre. */
export function fromGw(raw: Raw): CTrack {
	const md5 = typeof raw.ALB_PICTURE === 'string' && raw.ALB_PICTURE
	return {
		id: trackId(raw.SNG_ID),
		kind: 'track',
		deezerId: String(raw.SNG_ID),
		title: [raw.SNG_TITLE, raw.VERSION].filter(Boolean).join(' ') || 'Sconosciuto',
		artist: raw.ART_NAME ?? 'Sconosciuto',
		artistId: raw.ART_ID ? artistId(raw.ART_ID) : '',
		album: raw.ALB_TITLE ?? 'Sconosciuto',
		albumId: raw.ALB_ID ? albumId(raw.ALB_ID) : '',
		cover: md5 ? `https://e-cdns-images.dzcdn.net/images/cover/${md5}/1000x1000-000000-80-0-0.jpg` : undefined,
		duration: Number(raw.DURATION) || 0,
		track: raw.TRACK_NUMBER ? Number(raw.TRACK_NUMBER) : undefined,
		disc: raw.DISK_NUMBER ? Number(raw.DISK_NUMBER) : undefined,
		year: year(raw.PHYSICAL_RELEASE_DATE ?? raw.DIGITAL_RELEASE_DATE),
		isrc: raw.ISRC,
		explicit: raw.EXPLICIT_LYRICS === '1' || raw.EXPLICIT_LYRICS === 1,
		popularity: Number(raw.RANK) || undefined,
		gain: raw.GAIN !== undefined && raw.GAIN !== '' && Number.isFinite(Number(raw.GAIN)) ? Number(raw.GAIN) : undefined,
		bpm: raw.BPM !== undefined && raw.BPM !== '' && Number.isFinite(Number(raw.BPM)) ? Number(raw.BPM) : undefined,
		artists: Array.isArray(raw.ARTISTS) ? raw.ARTISTS.map((a: Raw) => ({ id: artistId(a.ART_ID), name: String(a.ART_NAME) })) : undefined
	}
}

/** Il mix di un brano, senza il brano stesso. */
export async function trackMix(id: string): Promise<CTrack[]> {
	const parsed = parseId(id)
	if (parsed?.kind !== 'track') return []
	const key = `gw:mix:${parsed.deezerId}`
	const hit = memo.get(key)
	if (hit && Date.now() - hit.at < param('deezerMemoMinutes') * 60_000) return JSON.parse(hit.text) as CTrack[]
	const raw = await gate(() => gwGuest<{ data?: Raw[] }>('song.getSearchTrackMix', { sng_id: parsed.deezerId, start_with_input_track: false }))
	const tracks = (raw.data ?? []).map(fromGw).filter((t) => t.id !== id)
	rememberAll(tracks)
	memo.set(key, { at: Date.now(), text: JSON.stringify(tracks) })
	return tracks
}

/** Un id arrivato da una ricerca puo' non essere ancora in cache: prima di
 *  metterlo in playlist o tra i preferiti ci assicuriamo di avere i metadati,
 *  altrimenti la playlist mostrerebbe righe vuote. */
export async function ensureTracks(ids: string[]) {
	await Promise.all(
		ids.filter((id) => id.startsWith('tr-') && !cached(id, true)).map((id) => getTrack(id).catch(() => undefined))
	)
}

/* ---------- import da altre piattaforme ----------
 * Una playlist di Spotify o Apple Music arriva come titolo + artista (e a
 * volte ISRC, dai CSV di Exportify). L'ISRC e' la stessa registrazione su
 * tutte le piattaforme: se c'e', vince. Altrimenti la ricerca avanzata di
 * Deezer (una chiamata, non le dieci della ricerca normale: una playlist puo'
 * avere mille brani) e un controllo severo su titolo e artista. Meglio un
 * brano "non trovato" nell'elenco che un brano sbagliato nella playlist. */

export type ForeignTrack = { title: string; artist: string; isrc?: string }

/** "Song - Remastered 2011", "Song (feat. X)", "Song [Live]", "Song feat. X": la parte che
 *  conta per dire che e' la stessa canzone. */
const plainTitle = (t: string) => t.replace(/\s+-\s+.*$/, '').replace(/[([].*$/, '').replace(/\s+(feat|ft)\.?\s.*$/i, '').trim()
const coreTitle = (t: string) => norm(plainTitle(t)) || norm(t)

/** Vero se il brano di Deezer e' quello descritto. L'artista della sorgente
 *  puo' essere un elenco ("Eurythmics, Annie Lennox, Dave Stewart"): basta
 *  che ci sia quello principale di Deezer. */
export function sameTrack(want: ForeignTrack, got: Pick<CTrack, 'title' | 'artist'>): boolean {
	const artist = norm(got.artist)
	const artistOk = norm(want.artist).includes(artist) || similar(norm(want.artist.split(/,|&| feat\.? /i)[0] ?? ''), artist) >= 0.85
	return artistOk && similar(coreTitle(want.title), coreTitle(got.title)) >= 0.85
}

export async function findTrack(want: ForeignTrack): Promise<CTrack | undefined> {
	if (want.isrc && /^[A-Z0-9]{12}$/i.test(want.isrc)) {
		try {
			const raw = await dz<Raw>(`/track/isrc:${want.isrc.toUpperCase()}`)
			if (raw?.id) {
				const track = toTrack(raw)
				remember(track)
				return track
			}
		} catch {
			// ISRC sconosciuto a Deezer: si prova col testo
		}
	}
	const clean = (s: string) => s.replace(/"/g, ' ').trim()
	const first = clean(want.artist.split(/,|&| feat\.? /i)[0] ?? want.artist)
	// the last one for Spotify's "Song (with X)" and "Song feat. X": Deezer finds nothing with the guests in the title
	const queries = [`artist:"${first}" track:"${clean(want.title.replace(/\s+-\s+.*$/, ''))}"`, `${first} ${clean(want.title)}`, `${first} ${clean(plainTitle(want.title) || want.title)}`]
	for (const q of new Set(queries)) {
		const found = await dz<{ data?: Raw[] }>(`/search/track?limit=5&q=${encodeURIComponent(q)}`)
		const hit = (found.data ?? []).map((raw) => toTrack(raw)).find((t) => sameTrack(want, t))
		if (hit) {
			remember(hit)
			return hit
		}
	}
	return undefined
}
