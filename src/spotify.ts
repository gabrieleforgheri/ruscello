import { createHmac } from 'node:crypto'
import { fetch as fetchVia, type Dispatcher } from 'undici'
import { italianExit } from './uscita.ts'
import { baseTitle } from './rank.ts'
import * as catalog from './catalog.ts'
import { getDb, getSetting, param } from './db.ts'

/* Gli ascolti di Spotify nella pagina di un artista di yG Music: gli
 * ascoltatori mensili e gli ascolti di ogni brano, come nella sua app.
 *
 * Spotify non li da' con un'API pubblica, quindi:
 * - l'artista Spotify da quello Deezer passa da MusicBrainz (il link Deezer
 *   porta all'artista, e l'artista ha il link Spotify). Wikidata ha la stessa
 *   coppia ma gli mancava Gue', MusicBrainz no;
 * - la pagina pubblica dell'artista (open.spotify.com/artist/...) porta nello
 *   stato iniziale gli ascoltatori mensili esatti e i 5 brani piu' ascoltati;
 * - gli altri brani da kworb.net, che raccoglie gli ascolti Spotify di tutti i
 *   brani di un artista una volta al giorno.
 * Tutto in memoria: dopo un riavvio si richiede. Se una fonte non risponde,
 * la pagina resta senza numeri, come prima. */

const UA = 'yG-Music/1.0 ( https://music.yrb4g.com )'
const HOUR = 3_600_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type Plays = { title: string; plays: number }
export type ArtistStats = { listeners?: number; plays: Record<string, number>; avatar?: string; header?: string; gallery?: string[]; bio?: string }

const stats = new Map<string, { value: ArtistStats; at: number }>()

// MusicBrainz chiede al massimo una richiesta al secondo per client
let mbTurn: Promise<unknown> = Promise.resolve()
function mb(path: string): Promise<any> {
	const run = mbTurn.then(async () => {
		const res = await fetch(`https://musicbrainz.org/ws/2/${path}`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
		if (res.status === 404) return undefined
		if (!res.ok) throw new Error(`musicbrainz ${res.status}`)
		return res.json()
	})
	mbTurn = run.then(
		() => sleep(1100),
		() => sleep(1100)
	)
	return run
}

/* Deezer artist → Spotify artist and its avatar, in `spotify_artists`: every
 * artist list shows the avatar, so it must be known without asking anyone. */
type Known = { spotifyId: string | null; avatar: string | null; at: number; verified: boolean }
let known: Map<string, Known> | undefined
function table(): Map<string, Known> {
	if (!known) {
		known = new Map()
		for (const r of getDb().prepare('SELECT deezer_id, spotify_id, avatar, checked_at, verified FROM spotify_artists').all() as any[])
			known.set(r.deezer_id, { spotifyId: r.spotify_id, avatar: r.avatar, at: r.checked_at, verified: !!r.verified })
	}
	return known
}
function remember(deezerId: string, spotifyId: string | null, avatar: string | null, verified = true) {
	table().set(deezerId, { spotifyId, avatar, at: Date.now(), verified })
	getDb()
		.prepare('INSERT OR REPLACE INTO spotify_artists (deezer_id, spotify_id, avatar, checked_at, verified) VALUES (?, ?, ?, ?, ?)')
		.run(deezerId, spotifyId, avatar, Date.now(), Number(verified))
}
const stale = (k: Known) => Date.now() - k.at > param('spotifyRecheckDays') * 24 * HOUR

/** A name as Spotify and Deezer may both write it: no accents, case or extra spaces. */
export const nameKey = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The one search result with exactly this name; two namesakes → null, better
 *  Deezer's photo than someone else's. */
export function sameName(items: { name: string; id: string }[], name: string): string | null {
	const same = items.filter((i) => nameKey(i.name) === nameKey(name))
	return same.length === 1 ? same[0]!.id : null
}

/** The Spotify artist who signs these recordings (searchTracks results, one list per ISRC):
 *  exactly one with this name among them, else null. */
export function provenArtist(found: { name: string; id: string }[][], name: string): string | null {
	return sameName([...new Map(found.flat().map((a) => [a.id, a])).values()], name)
}

/* A name is not an identity (namesakes, and Spotify's search does not always list them all):
 * the same recordings (ISRC) on both sides are. */
async function artistByRecordings(deezerId: string, name: string): Promise<string | null> {
	const isrcs = await catalog.releaseIsrcs(deezerId, param('spotifyProofReleases'))
	return provenArtist(await Promise.all(isrcs.map(async (isrc) => (await spotifyTrack(isrc)).artists)), name)
}

/** L'artista Spotify di un artista Deezer, o null se MusicBrainz non lo sa
 *  (e i suoi brani su Spotify non portano a un solo artista con quel nome). */
export async function spotifyArtistId(deezerId: string, name?: string): Promise<string | null> {
	const hit = table().get(deezerId)
	// chi non c'e' si richiede dopo qualche giorno: su MusicBrainz i link si aggiungono
	if (hit && (hit.spotifyId || !stale(hit))) {
		// matched by name alone: served as it is, checked again behind
		if (!hit.verified && name) recheckLater(deezerId, name)
		return hit.spotifyId
	}
	return match(deezerId, name, true)
}

/** `waited`: someone is waiting for the answer, so the recordings are asked alongside MusicBrainz. */
async function match(deezerId: string, name: string | undefined, waited = false): Promise<string | null> {
	const byName = name && getSetting('spotifyNameMatch') === 'si' ? name : undefined
	const early = byName && waited ? artistByRecordings(deezerId, byName) : undefined
	early?.catch(() => {})
	let id: string | null = null
	let down: unknown
	try {
		const url = await mb(`url?resource=${encodeURIComponent(`https://www.deezer.com/artist/${deezerId}`)}&inc=artist-rels&fmt=json`)
		const mbid = url?.relations?.find((r: any) => r.artist?.id)?.artist.id
		const artist = mbid ? await mb(`artist/${mbid}?inc=url-rels&fmt=json`) : undefined
		const links: string[] = (artist?.relations ?? []).map((r: any) => String(r.url?.resource ?? ''))
		id = links.map((u) => u.match(/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})/)?.[1]).find(Boolean) ?? null
	} catch (e) {
		down = e
	}
	if (!id && byName) id = await (early ?? artistByRecordings(deezerId, byName))
	// MusicBrainz busy and the recordings say nothing: not "not found", asked again next time
	if (!id && down) throw down
	// without the name the search was not tried: "not found" would be premature
	if (id || name || getSetting('spotifyNameMatch') !== 'si') {
		const old = table().get(deezerId)
		if (old && old.spotifyId !== id) stats.delete(`ar-${deezerId}`)
		remember(deezerId, id, old?.spotifyId === id ? old.avatar : null)
	}
	return id
}

/** Spotify's genres of these artists ("classic rock", "indie folk"), for Wrapped: from
 *  `spotify_genres`, the missing or old ones asked 50 at a time (Web API, anonymous token). */
export async function artistGenres(spotifyIds: string[]): Promise<Map<string, string[]>> {
	const db = getDb()
	const out = new Map<string, string[]>()
	const read = db.prepare('SELECT genres, checked_at FROM spotify_genres WHERE spotify_id = ?')
	const missing: string[] = []
	for (const id of new Set(spotifyIds)) {
		const r = read.get(id) as { genres: string; checked_at: number } | undefined
		if (r && Date.now() - r.checked_at < param('spotifyRecheckDays') * 24 * HOUR) out.set(id, JSON.parse(r.genres))
		else missing.push(id)
	}
	const save = db.prepare('INSERT OR REPLACE INTO spotify_genres (spotify_id, genres, checked_at) VALUES (?, ?, ?)')
	for (let i = 0; i < missing.length; i += 50) {
		const ids = missing.slice(i, i + 50).filter((id) => /^[A-Za-z0-9]{22}$/.test(id))
		if (!ids.length) continue
		const res = await fetch(`https://api.spotify.com/v1/artists?ids=${ids.join(',')}`, {
			headers: { authorization: `Bearer ${await anonymousToken()}`, accept: 'application/json' },
			signal: AbortSignal.timeout(8000)
		})
		if (!res.ok) throw new Error(`spotify artists ${res.status}`)
		const body: any = await res.json()
		for (const a of Array.isArray(body?.artists) ? body.artists : []) {
			if (typeof a?.id !== 'string' || !ids.includes(a.id)) continue
			const genres = (Array.isArray(a.genres) ? a.genres : []).filter((g: unknown): g is string => typeof g === 'string' && g.length < 80).slice(0, 20)
			save.run(a.id, JSON.stringify(genres), Date.now())
			out.set(a.id, genres)
		}
	}
	return out
}

/** Lo stato iniziale della pagina pubblica di un artista Spotify. */
export function parseArtistPage(html: string, spotifyId: string): { listeners?: number; tracks: Plays[] } {
	const b64 = html.match(/<script id="initialState" type="text\/plain">([^<]+)<\/script>/)?.[1]
	if (!b64) return { tracks: [] }
	const a = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))?.entities?.items?.[`spotify:artist:${spotifyId}`]
	const listeners = Number(a?.stats?.monthlyListeners)
	const tracks = (a?.discography?.topTracks?.items ?? []).map((x: any) => ({ title: String(x.track?.name ?? ''), plays: Number(x.track?.playcount) }))
	return { listeners: Number.isFinite(listeners) ? listeners : undefined, tracks: tracks.filter((t: Plays) => t.title && Number.isFinite(t.plays)) }
}

const entities: Record<string, string> = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>' }
/** La tabella dei brani di kworb.net: titolo e ascolti totali. */
export function parseKworb(html: string): Plays[] {
	return [...html.matchAll(/<tr><td class="text"><div>(?:\* )?<a [^>]*>([^<]+)<\/a><\/div><\/td><td>([\d,]+)<\/td>/g)].map((m) => ({
		title: m[1]!.replace(/&(amp|quot|#39|lt|gt);/g, (_, e) => entities[e]!),
		plays: Number(m[2]!.replace(/,/g, ''))
	}))
}

/** La stessa canzone su Spotify e su Deezer: senza parentesi, "feat." e "- Remastered". */
export const titleKey = (title: string) => baseTitle(title.replace(/\s+[-–]\s.*$/, '').replace(/\s+(feat|ft|with)\.?\s.*$/i, ''))

async function page(url: string, ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'): Promise<string | undefined> {
	const res = await fetch(url, { headers: { 'user-agent': ua, 'accept-language': 'en' }, signal: AbortSignal.timeout(8000) }).catch(() => undefined)
	return res?.ok ? res.text() : undefined
}

/* A public playlist's songs without keys or login (the Top 50 charts, charts.ts): the "embed" page
 * carries them in its __NEXT_DATA__, in order, title and artists but no ISRC. The same source as the
 * site's playlist import (yG repo, lib/importa.js). */
export type PlaylistSong = { id: string; title: string; artist: string }

/** The songs of an embed playlist page, or none when the page is not what it used to be. */
export function parseEmbedPlaylist(html: string): PlaylistSong[] {
	let list: unknown
	try {
		list = JSON.parse(html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s)?.[1] ?? 'null')?.props?.pageProps?.state?.data?.entity?.trackList
	} catch {
		return []
	}
	if (!Array.isArray(list)) return []
	return list.slice(0, 200).flatMap((t) => {
		const id = typeof t?.uri === 'string' ? /^spotify:track:([A-Za-z0-9]{22})$/.exec(t.uri)?.[1] : undefined
		// artists come as "A,\u00a0B"
		return id && typeof t.title === 'string' && typeof t.subtitle === 'string' ? [{ id, title: t.title.slice(0, 300), artist: t.subtitle.replace(/\u00a0/g, ' ').slice(0, 300) }] : []
	})
}

export async function playlistSongs(playlistId: string): Promise<PlaylistSong[]> {
	if (!/^[A-Za-z0-9]{22}$/.test(playlistId)) return []
	const html = (await page(`https://open.spotify.com/embed/playlist/${playlistId}`)) ?? ''
	// the page of a Top 50 weighs under 100 kB: anything huge is not parsed
	return html.length > 2_000_000 ? [] : parseEmbedPlaylist(html)
}

/** Ascoltatori mensili e ascolti dei brani popolari di un artista (ar-...),
 *  per id del brano. I numeri di Spotify valgono piu' di quelli di kworb,
 *  che si aggiornano una volta al giorno. */
export async function artistStats(artistId: string): Promise<ArtistStats> {
	const hit = stats.get(artistId)
	if (hit && Date.now() - hit.at < 6 * HOUR) return hit.value
	// only ar- ids: an album or playlist title must never become an artist search
	const parsed = catalog.parseId(artistId)
	if (parsed?.kind !== 'artist') return { plays: {} }
	const deezerId = parsed.deezerId
	const name = catalog.cached<catalog.CArtist>(artistId, true)?.name ?? (await catalog.getArtist(artistId).catch(() => undefined))?.artist.name
	const spotifyId = deezerId ? await spotifyArtistId(deezerId, name).catch(() => null) : null
	if (!deezerId || !spotifyId) return { plays: {} }
	const [spotifyHtml, kworbHtml, top, look] = await Promise.all([
		page(`https://open.spotify.com/artist/${spotifyId}`),
		page(`https://kworb.net/spotify/artist/${spotifyId}_songs.html`),
		catalog.artistPopular(artistId, 50).catch(() => []),
		artistVisuals(spotifyId).catch((e) => void console.warn('visuals:', artistId, (e as Error).message))
	])
	// matched again while we were asking: these numbers are someone else's, not kept
	const same = () => table().get(deezerId)?.spotifyId === spotifyId
	if (look?.avatar && same()) remember(deezerId, spotifyId, look.avatar, table().get(deezerId)!.verified)
	const spotify = spotifyHtml ? parseArtistPage(spotifyHtml, spotifyId) : { tracks: [] }
	const byTitle = new Map<string, number>()
	// kworb ha anche le versioni (live, remix): vale la piu' ascoltata
	for (const t of kworbHtml ? parseKworb(kworbHtml) : []) byTitle.set(titleKey(t.title), Math.max(byTitle.get(titleKey(t.title)) ?? 0, t.plays))
	for (const t of spotify.tracks) byTitle.set(titleKey(t.title), t.plays)
	const plays: Record<string, number> = {}
	for (const t of top) {
		const n = byTitle.get(titleKey(t.title))
		if (n) plays[t.id] = n
	}
	const value = { listeners: spotify.listeners, plays, ...look }
	if (spotifyHtml && same()) stats.set(artistId, { value, at: Date.now() })
	return value
}

/* ---------- Canvas ----------
 * Il video breve in loop che Spotify mette dietro al player a tutto schermo.
 * Nessuna API pubblica, quindi le stesse strade del web player:
 * - l'ISRC del brano Deezer diventa l'id Spotify con la ricerca, col token
 *   anonimo della pagina embed. Since 28/09/2026 through pathfinder, the web
 *   player's own GraphQL: /v1/search answers 429 QUOTA_EXCEEDED to every web
 *   player token, anonymous or logged in, from any IP (retry-after up to a day);
 * - il Canvas lo da' solo un account con l'accesso fatto: il cookie sp_dc
 *   (SPOTIFY_SP_DC) diventa un token dal web player, che lo chiede con un
 *   TOTP. I segreti del TOTP Spotify li cambia ogni pochi giorni: si leggono
 *   dall'elenco che tiene aggiornato spot-secrets-go.
 * Senza SPOTIFY_SP_DC, o se una strada si rompe, niente video: il player
 * mostra la copertina come sempre. */

const SECRETS = 'https://raw.githubusercontent.com/xyloflake/spot-secrets-go/main/secrets/secretDict.json'
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

/** TOTP (RFC 6238): HMAC-SHA1 sui passi di 30 secondi, 6 cifre. */
export function totp(key: Buffer, ms: number): string {
	const step = Buffer.alloc(8)
	step.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)))
	const h = createHmac('sha1', key).update(step).digest()
	return String((h.readUInt32BE(h[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** Dal segreto offuscato del web player alla chiave del TOTP. */
export const totpKey = (secret: number[]) => Buffer.from(secret.map((b, i) => b ^ ((i % 33) + 9)).join(''), 'utf8')

type Token = { value: string; until: number }
let userToken: Token | undefined
let embedToken: Token | undefined
let secret: { ver: string; key: Buffer; at: number } | undefined

async function totpSecret() {
	if (secret && Date.now() - secret.at < HOUR) return secret
	const all = (await (await fetch(SECRETS, { signal: AbortSignal.timeout(8000) })).json()) as Record<string, number[]>
	const ver = Object.keys(all).sort((a, b) => Number(b) - Number(a))[0]!
	return (secret = { ver, key: totpKey(all[ver]!), at: Date.now() })
}

async function spotifyToken(): Promise<string> {
	if (userToken && Date.now() < userToken.until - 60_000) return userToken.value
	const { ver, key } = await totpSecret()
	const code = totp(key, Date.now())
	const res = await fetch(`https://open.spotify.com/api/token?reason=init&productType=mobile-web-player&totp=${code}&totpServer=${code}&totpVer=${ver}`, {
		headers: { 'user-agent': BROWSER, origin: 'https://open.spotify.com/', referer: 'https://open.spotify.com/', cookie: `sp_dc=${process.env.SPOTIFY_SP_DC}` },
		signal: AbortSignal.timeout(8000)
	})
	const d: any = res.ok ? await res.json() : undefined
	if (!d?.accessToken || d.isAnonymous) throw new Error(`spotify token ${res.status}`)
	userToken = { value: d.accessToken, until: Number(d.accessTokenExpirationTimestampMs) }
	return userToken.value
}

async function anonymousToken(): Promise<string> {
	if (embedToken && Date.now() < embedToken.until - 60_000) return embedToken.value
	const html = await page('https://open.spotify.com/embed/track/7ijBMRypP26HhCStJoIWdn')
	const value = html?.match(/"accessToken":"([^"]+)"/)?.[1]
	if (!value) throw new Error('spotify embed token')
	embedToken = { value, until: Number(html!.match(/"accessTokenExpirationTimestampMs":(\d+)/)?.[1] ?? Date.now() + HOUR) }
	return value
}

/** The web player's search bundle (xpui-routes-search.<hash>.js), from its
 *  main bundle: chunk names and chunk hashes are two maps keyed by the same id. */
export function searchBundle(mainJs: string, base: string): string | undefined {
	const id = mainJs.match(/(\d+):"xpui-routes-search"/)?.[1]
	const hash = id && mainJs.match(new RegExp(`\\b${id}:"([0-9a-f]{8})"`))?.[1]
	return hash ? `${base}xpui-routes-search.${hash}.js` : undefined
}

/** A persisted query's hash in a web player bundle: "name","query","sha256". */
export const persistedHash = (js: string, operation: string) => js.match(new RegExp(`"${operation}","query","([0-9a-f]{64})"`))?.[1]

// pathfinder only knows persisted queries, and their hashes change with the
// web player's releases: read from its bundles (the main one, then search's),
// kept until a query with that hash fails
const hashes = new Map<string, Promise<string>>()
function persisted(operation: string): Promise<string> {
	// one lookup at a time per operation: the bundles weigh megabytes
	if (!hashes.has(operation)) hashes.set(operation, readHash(operation).catch((e) => (hashes.delete(operation), Promise.reject(e))))
	return hashes.get(operation)!
}
async function readHash(operation: string): Promise<string> {
	// a desktop browser: a short user agent gets the mobile web player, without these bundles
	const home = await page('https://open.spotify.com/', BROWSER)
	const main = home?.match(/src="(https:\/\/[^"]+\/web-player\.[0-9a-f]+\.js)"/)?.[1]
	const mainJs = (main && (await page(main))) || ''
	let hash = persistedHash(mainJs, operation)
	if (!hash && main) {
		const bundle = searchBundle(mainJs, main.slice(0, main.lastIndexOf('/') + 1))
		hash = bundle && persistedHash((await page(bundle)) ?? '', operation)
	}
	if (!hash) throw new Error(`spotify ${operation} hash`)
	return hash
}

/** A web player GraphQL query with the anonymous embed token. */
async function pathfinder(operation: string, variables: object): Promise<any> {
	const res = await fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
		method: 'POST',
		headers: { authorization: `Bearer ${await anonymousToken()}`, 'content-type': 'application/json;charset=UTF-8', 'app-platform': 'WebPlayer' },
		body: JSON.stringify({ variables, operationName: operation, extensions: { persistedQuery: { version: 1, sha256Hash: await persisted(operation) } } }),
		signal: AbortSignal.timeout(8000)
	})
	if (!res.ok) throw new Error(`spotify ${operation} ${res.status}`)
	const body: any = await res.json()
	// a new web player release (unknown hash): read it again next time
	if (!body?.data) hashes.delete(operation)
	return body
}

/** Only Spotify's image CDNs reach the clients, as https. */
// the path too: these URLs end up inside CSS url("...") in yG Music
const spotifyImage = (url: unknown) => (typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)\/[A-Za-z0-9/._-]+$/.test(url) ? url : undefined)

/** The widest of an image's sources (Spotify lists them in no fixed order). */
function widest(sources: unknown): string | undefined {
	if (!Array.isArray(sources)) return undefined
	const size = (s: any) => Number(s?.width ?? s?.maxWidth ?? 0)
	return spotifyImage(sources.filter((s) => spotifyImage(s?.url)).sort((a, b) => size(b) - size(a))[0]?.url)
}

/** The "Artist pick": what the artist pinned on their page. */
export type Pick = { type: string; title: string; subtitle: string; comment?: string; cover?: string; image?: string }
export type Visuals = { avatar?: string; header?: string; gallery: string[]; bio?: string; color?: string; pick?: Pick }

/** queryArtistOverview → avatar (≤640), the wide header (≤2660×1140), the gallery
 *  and the biography as plain text (Spotify links artists and albums in it). */
export function parseVisuals(body: any): Visuals {
	const a = body?.data?.artistUnion
	const gallery: string[] = (a?.visuals?.gallery?.items ?? []).map((i: any) => widest(i?.sources)).filter(Boolean)
	const bio = String(a?.profile?.biography?.text ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()
	const out: Visuals = { avatar: widest(a?.visuals?.avatarImage?.sources), header: widest(a?.headerImage?.data?.sources), gallery, bio: bio || undefined }
	// the band under the header, in the header's colour
	const c = a?.visualIdentity?.wideFullBleedImage?.extractedColorSet?.highContrast?.backgroundBase
	if ([c?.red, c?.green, c?.blue].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) out.color = `rgb(${c.red} ${c.green} ${c.blue})`
	const p = a?.profile?.pinnedItem
	const text = (x: unknown) => (typeof x === 'string' ? x.slice(0, 300) : '')
	if (p && text(p.title))
		out.pick = {
			type: text(p.type),
			title: text(p.title),
			subtitle: text(p.subtitle),
			comment: text(p.comment) || undefined,
			cover: widest(p.itemV2?.data?.coverArt?.sources),
			image: spotifyImage(p.backgroundImageV2?.data?.sources?.[0]?.url)
		}
	return out
}

async function artistVisuals(spotifyId: string): Promise<Visuals> {
	const body = await pathfinder('queryArtistOverview', { uri: `spotify:artist:${spotifyId}`, locale: '', includePrerelease: true })
	if (!body?.data?.artistUnion) throw new Error('spotify queryArtistOverview')
	return parseVisuals(body)
}

/** The cover of the first search hit, kept for albums Deezer has no cover for. */
export const searchCover = (items: any[]) => widest(items[0]?.item?.data?.albumOfTrack?.coverArt?.sources)

// gli id Spotify di un ISRC non cambiano: senza scadenza. Sono piu' d'uno
// (singolo, album, deluxe, raccolte) e il Canvas sta su uno solo, mentre la
// ricerca mette spesso prima il singolo: si chiedono tutti in una richiesta
type Recording = { ids: string[]; cover?: string; artists: { name: string; id: string }[] }
const trackIds = new Map<string, Recording>()
async function spotifyTrack(isrc: string): Promise<Recording> {
	if (trackIds.has(isrc)) return trackIds.get(isrc)!
	const body = await pathfinder('searchTracks', { searchTerm: `isrc:${isrc}`, offset: 0, limit: 10, numberOfTopResults: 5, includeAudiobooks: false, includePreReleases: false })
	const items: { item?: { data?: { uri?: string; artists?: { items?: { uri?: string; profile?: { name?: string } }[] } } } }[] | undefined = body?.data?.searchV2?.tracksV2?.items
	if (!items) throw new Error('spotify search')
	const artists = items.flatMap((i) => i.item?.data?.artists?.items ?? []).map((a) => ({ name: String(a.profile?.name ?? ''), id: a.uri?.split(':')[2] ?? '' }))
	const hit = { ids: items.map((i) => i.item?.data?.uri?.split(':')[2]).filter((id): id is string => !!id), cover: searchCover(items), artists }
	trackIds.set(isrc, hit)
	return hit
}
const spotifyTrackIds = async (isrc: string) => (await spotifyTrack(isrc)).ids

/* ---------- Artist photos and missing covers ----------
 * The Spotify avatar replaces Deezer's photo everywhere once known. Unknown
 * artists are looked up in the background, one at a time (MusicBrainz wants
 * one request a second), so no list waits: the first time they show Deezer's. */

// artists never looked up, and (behind them) rows matched by name to check again
const queue = new Map<string, string>()
const rechecks = new Map<string, string>()
let draining = false
let spent = { hour: 0, n: 0, again: 0 }

function budget() {
	const hour = Math.floor(Date.now() / HOUR)
	if (spent.hour !== hour) spent = { hour, n: 0, again: 0 }
	return { fresh: param('spotifyLookupsPerHour') - spent.n, again: param('spotifyRechecksPerHour') - spent.again }
}

function recheckLater(deezerId: string, name: string) {
	if (rechecks.has(deezerId) || rechecks.size >= budget().again) return
	rechecks.set(deezerId, name)
	void drain()
}

async function drain() {
	if (draining) return
	draining = true
	try {
		while (queue.size || rechecks.size) {
			const from = queue.size ? queue : rechecks
			const [deezerId, name] = from.entries().next().value!
			const left = budget()
			if ((from === queue ? left.fresh : left.again) <= 0) {
				from.clear()
				continue
			}
			from === queue ? spent.n++ : spent.again++
			try {
				await catalog.inBackground(async () => {
					const id = await match(deezerId, name)
					if (id && !table().get(deezerId)?.avatar) remember(deezerId, id, (await artistVisuals(id)).avatar ?? null)
				})
			} catch (e) {
				console.warn('artist photo:', deezerId, (e as Error).message)
			}
			// only now: while it was being looked up, nobody queues it again
			from.delete(deezerId)
		}
	} finally {
		draining = false
	}
}

/** The photo of an artist: Spotify's avatar when known, otherwise Deezer's. */
export function artistPhoto(a: catalog.CArtist): string | undefined {
	if (getSetting('spotifyArtistPhotos') !== 'si' || !a.deezerId) return a.cover
	const k = table().get(a.deezerId)
	if (k && !k.verified) recheckLater(a.deezerId, a.name)
	if (k?.avatar) return k.avatar
	if ((!k || (k.verified && stale(k))) && !queue.has(a.deezerId) && queue.size < budget().fresh) {
		queue.set(a.deezerId, a.name)
		void drain()
	}
	return a.cover
}

// ponytail: no size limit, but only entities already cached and without a Deezer cover get here
const covers = new Map<string, { url?: string; at: number }>()

/** Spotify's cover of a cached track or album Deezer has none for (by ISRC;
 *  an album by its first track). Answers kept a day, errors an hour. */
export async function spotifyCover(entity: catalog.CTrack | catalog.CAlbum): Promise<string | undefined> {
	if (getSetting('spotifyCoverFallback') !== 'si') return undefined
	const hit = covers.get(entity.id)
	if (hit && Date.now() - hit.at < 24 * HOUR) return hit.url
	try {
		const trackId = entity.kind === 'track' ? entity.id : (await catalog.getAlbum(entity.id))?.tracks[0]?.id
		const isrc = trackId && (await catalog.trackIsrc(trackId))
		const url = isrc ? (await spotifyTrack(isrc)).cover : undefined
		covers.set(entity.id, { url, at: Date.now() })
		return url
	} catch (e) {
		console.warn('cover:', entity.id, (e as Error).message)
		covers.set(entity.id, { at: Date.now() - 23 * HOUR })
		return undefined
	}
}

/** La richiesta protobuf di canvaz-cache: { tracks: [{ track_uri }, ...] }.
 *  Risponde solo per i brani che un Canvas ce l'hanno. */
export function canvasRequest(uris: string[]): Buffer {
	return Buffer.concat(uris.map((uri) => {
		const u = Buffer.from(uri)
		return Buffer.concat([Buffer.from([0x0a, u.length + 2, 0x0a, u.length]), u])
	}))
}

/** L'URL del video nella risposta protobuf.
 *  ponytail: un'espressione regolare al posto di un decoder protobuf; se la risposta cambia forma, un decoder */
export const canvasUrl = (body: Buffer) => body.toString('latin1').match(/https:\/\/canvaz\.scdn\.co\/[\x21-\x7e]+?\.mp4/)?.[0]

const canvases = new Map<string, { url: string | null; at: number }>()

/** Il Canvas di un brano (tr-...), o null se non ce l'ha o non si riesce. */
export async function canvas(trackId: string): Promise<string | null> {
	// only real track ids reach the cache (it has no size limit)
	if (!process.env.SPOTIFY_SP_DC || catalog.parseId(trackId)?.kind !== 'track') return null
	const hit = canvases.get(trackId)
	if (hit && Date.now() - hit.at < 24 * HOUR) return hit.url
	try {
		const isrc = await catalog.trackIsrc(trackId)
		const ids = isrc ? await spotifyTrackIds(isrc) : []
		let url: string | null = null
		if (ids.length) {
			const res = await fetch('https://spclient.wg.spotify.com/canvaz-cache/v0/canvases', {
				method: 'POST',
				body: canvasRequest(ids.map((id) => `spotify:track:${id}`)),
				headers: { authorization: `Bearer ${await spotifyToken()}`, accept: 'application/protobuf', 'content-type': 'application/x-www-form-urlencoded', 'accept-language': 'en', 'user-agent': 'Spotify/9.0.34.593 iOS/18.4 (iPhone15,3)' },
				signal: AbortSignal.timeout(8000)
			})
			if (!res.ok) throw new Error(`canvaz ${res.status}`)
			url = canvasUrl(Buffer.from(await res.arrayBuffer())) ?? null
		}
		canvases.set(trackId, { url, at: Date.now() })
		return url
	} catch (e) {
		console.warn('canvas:', trackId, (e as Error).message)
		// un errore si riprova fra un'ora, non a ogni brano
		canvases.set(trackId, { url: null, at: Date.now() - 23 * HOUR })
		return null
	}
}

/* ---------- Credits ----------
 * Who performs, wrote and produced a track, as in the web player's "Credits":
 * ISRC → Spotify id (as for the Canvas), then track-credits-view on spclient,
 * which answers the anonymous embed token too. No SPOTIFY_SP_DC needed. */

export type Credit = { name: string; roles: string[] }
export type Credits = { people: Credit[]; sources: string[] }

// a group with no subroles still says what the person did: "Writers" → "writer"
const GROUP_ROLE: Record<string, string> = { performers: 'performer', writers: 'writer', producers: 'producer' }

/** track-credits-view's answer → one entry per person, in Spotify's order,
 *  roles lowercase and without repeats ("main artist", "producer"). */
export function parseCredits(body: any): Credits {
	const byName = new Map<string, Credit>()
	for (const group of body?.roleCredits ?? []) {
		const title = String(group?.roleTitle ?? '').toLowerCase()
		for (const a of group?.artists ?? []) {
			const name = String(a?.name ?? '').trim()
			if (!name) continue
			const subroles: string[] = (a.subroles ?? []).map((r: unknown) => String(r).toLowerCase()).filter(Boolean)
			const roles = subroles.length ? subroles : [GROUP_ROLE[title] ?? title].filter(Boolean)
			const key = name.toLowerCase()
			const hit = byName.get(key) ?? { name, roles: [] }
			for (const r of roles) if (!hit.roles.includes(r)) hit.roles.push(r)
			byName.set(key, hit)
		}
	}
	return { people: [...byName.values()], sources: (body?.sourceNames ?? []).map(String).filter(Boolean) }
}

const credited = new Map<string, { value: Credits | null; at: number }>()

/** The credits of a track (tr-...), or null when Spotify doesn't know it. */
export async function credits(trackId: string): Promise<Credits | null> {
	if (catalog.parseId(trackId)?.kind !== 'track') return null
	const hit = credited.get(trackId)
	if (hit && Date.now() - hit.at < 24 * HOUR) return hit.value
	try {
		const isrc = await catalog.trackIsrc(trackId)
		const id = isrc ? (await spotifyTrackIds(isrc))[0] : undefined
		let value: Credits | null = null
		if (id) {
			const res = await fetch(`https://spclient.wg.spotify.com/track-credits-view/v0/experimental/${id}/credits`, {
				headers: { authorization: `Bearer ${await anonymousToken()}`, 'app-platform': 'WebPlayer', accept: 'application/json' },
				signal: AbortSignal.timeout(8000)
			})
			if (!res.ok) throw new Error(`credits ${res.status}`)
			value = parseCredits(await res.json())
			if (!value.people.length) value = null
		}
		credited.set(trackId, { value, at: Date.now() })
		return value
	} catch (e) {
		console.warn('credits:', trackId, (e as Error).message)
		// retried in an hour, not on every track
		credited.set(trackId, { value: null, at: Date.now() - 23 * HOUR })
		return null
	}
}

/* ---------- Search ----------
 * Search follows Spotify's (owner 12/12/2026): its order, mapped onto Deezer by
 * catalog.ts. Anonymous token and requests through the Italian VPN exit, owner's
 * choice over the logged-in token (no personal taste for everyone): from the VPS,
 * in Germany, Spotify answers for the German market ("anna" gave Heino). No VPN,
 * a failure or a slow answer: no Spotify, the search stays Deezer's. */

/** lyrics: Spotify found the query in the song's words, not its title ("Lyrics match") */
export type SpotifySearch = { tracks: { title: string; artist: string; durationMs?: number; lyrics?: boolean }[] }

let italianToken: Promise<Token> | undefined

function searchToken(exit: Dispatcher): Promise<string> {
	if (!italianToken) {
		italianToken = loadToken(exit).catch((e) => ((italianToken = undefined), Promise.reject(e)))
	}
	return italianToken.then((t) => {
		if (Date.now() >= t.until - 60_000) {
			italianToken = undefined
			return searchToken(exit)
		}
		// renewed ahead, so no search has to wait for it
		if (Date.now() > t.until - 10 * 60_000 && !renewing)
			renewing = loadToken(exit)
				.then((fresh) => void (italianToken = Promise.resolve(fresh)), () => undefined)
				.finally(() => (renewing = undefined))
		return t.value
	})
}

let renewing: Promise<void> | undefined

async function loadToken(exit: Dispatcher): Promise<Token> {
	const res = await fetchVia('https://open.spotify.com/embed/track/7ijBMRypP26HhCStJoIWdn', { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, dispatcher: exit, signal: AbortSignal.timeout(8000) })
	const html = await res.text()
	const value = html.match(/"accessToken":"([^"]+)"/)?.[1]
	if (!value) throw new Error('spotify embed token')
	const until = Number(html.match(/"accessTokenExpirationTimestampMs":(\d+)/)?.[1] ?? Date.now() + HOUR)
	// a token already expired (a clock ahead, another unit) would be reloaded forever
	if (!(until > Date.now() + 2 * 60_000)) throw new Error('spotify embed token expired')
	return { value, until }
}

/** At startup: the token and the query's hash take seconds the first time, more
 *  than a search waits for Spotify. */
export function warmSpotifySearch() {
	const exit = italianExit()
	if (exit && getSetting('spotifySearch') === 'si') void Promise.all([searchToken(exit), persisted('searchDesktop')]).catch(() => undefined)
}

export function parseSearch(body: any): SpotifySearch | undefined {
	const s = body?.data?.searchV2
	if (!s) return undefined
	const str = (x: unknown) => (typeof x === 'string' ? x : undefined)
	return {
		tracks: (s.tracksV2?.items ?? [])
			.map((i: any) => {
				const d = i?.item?.data
				const lyrics = Array.isArray(i?.matchedFields) && i.matchedFields.includes('LYRICS')
				return { title: str(d?.name), artist: str(d?.artists?.items?.[0]?.profile?.name), durationMs: Number(d?.duration?.totalMilliseconds) || undefined, ...(lyrics && { lyrics }) }
			})
			.filter((t: any) => t.title && t.artist)
	}
}

async function askSpotify(q: string, exit: Dispatcher, cancel?: AbortSignal): Promise<SpotifySearch | undefined> {
	const res = await fetchVia('https://api-partner.spotify.com/pathfinder/v2/query', {
		method: 'POST',
		dispatcher: exit,
		headers: { authorization: `Bearer ${await searchToken(exit)}`, 'content-type': 'application/json;charset=UTF-8', 'app-platform': 'WebPlayer' },
		body: JSON.stringify({
			variables: { searchTerm: q, offset: 0, limit: 10, numberOfTopResults: 5, includeAudiobooks: false, includeArtistHasConcertsField: false, includePreReleases: true, includeLocalConcertsField: false, includeAuthors: false },
			operationName: 'searchDesktop',
			extensions: { persistedQuery: { version: 1, sha256Hash: await persisted('searchDesktop') } }
		}),
		signal: AbortSignal.any([AbortSignal.timeout(8000), ...(cancel ? [cancel] : [])])
	})
	if (!res.ok) throw new Error(`spotify searchDesktop ${res.status}`)
	const body: any = await res.json()
	// only an unknown hash (a new web player release) is read again: an error about one
	// search's text must not make every search download the bundles
	if (!body?.data && /persisted/i.test(JSON.stringify(body?.errors ?? ''))) hashes.delete('searchDesktop')
	return parseSearch(body)
}

/** Spotify's answer within spotifySearchTimeoutMs, else undefined. The token and the
 *  query hash, slow the first time, keep loading for the next search. */
// remembered like Deezer's searches: the next page of the same search must come out in the same order
const searches = new Map<string, { at: number; hit: SpotifySearch }>()

export async function spotifySearch(q: string, cancel?: AbortSignal): Promise<SpotifySearch | undefined> {
	const exit = italianExit()
	const key = q.trim().toLowerCase()
	if (!exit || getSetting('spotifySearch') !== 'si' || !key) return undefined
	const memo = searches.get(key)
	if (memo && Date.now() - memo.at < param('deezerMemoMinutes') * 60_000) return memo.hit
	const asked = askSpotify(q.trim(), exit, cancel).then(
		(hit) => {
			if (hit) searches.set(key, { at: Date.now(), hit })
			if (searches.size > 500) searches.delete(searches.keys().next().value!)
			return hit
		},
		() => undefined
	)
	const late = new Promise<undefined>((ok) => setTimeout(() => ok(undefined), param('spotifySearchTimeoutMs')).unref())
	return Promise.race([asked, late])
}
