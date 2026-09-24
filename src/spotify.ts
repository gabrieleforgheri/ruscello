import { baseTitle } from './rank.ts'
import * as catalog from './catalog.ts'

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
export type ArtistStats = { listeners?: number; plays: Record<string, number> }

// ponytail: cache in memoria senza tetto; con migliaia di artisti visitati diventa una tabella
const ids = new Map<string, { id: string | null; at: number }>()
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

/** L'artista Spotify di un artista Deezer, o null se MusicBrainz non lo sa. */
export async function spotifyArtistId(deezerId: string): Promise<string | null> {
	const hit = ids.get(deezerId)
	// chi non c'e' si richiede dopo un giorno: su MusicBrainz i link si aggiungono
	if (hit && (hit.id || Date.now() - hit.at < 24 * HOUR)) return hit.id
	const url = await mb(`url?resource=${encodeURIComponent(`https://www.deezer.com/artist/${deezerId}`)}&inc=artist-rels&fmt=json`)
	const mbid = url?.relations?.find((r: any) => r.artist?.id)?.artist.id
	const artist = mbid ? await mb(`artist/${mbid}?inc=url-rels&fmt=json`) : undefined
	const links: string[] = (artist?.relations ?? []).map((r: any) => String(r.url?.resource ?? ''))
	const id = links.map((u) => u.match(/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})/)?.[1]).find(Boolean) ?? null
	ids.set(deezerId, { id, at: Date.now() })
	return id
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

async function page(url: string): Promise<string | undefined> {
	const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'accept-language': 'en' }, signal: AbortSignal.timeout(8000) }).catch(() => undefined)
	return res?.ok ? res.text() : undefined
}

/** Ascoltatori mensili e ascolti dei brani popolari di un artista (ar-...),
 *  per id del brano. I numeri di Spotify valgono piu' di quelli di kworb,
 *  che si aggiornano una volta al giorno. */
export async function artistStats(artistId: string): Promise<ArtistStats> {
	const hit = stats.get(artistId)
	if (hit && Date.now() - hit.at < 6 * HOUR) return hit.value
	const deezerId = catalog.parseId(artistId)?.deezerId
	const spotifyId = deezerId ? await spotifyArtistId(deezerId).catch(() => null) : null
	if (!spotifyId) return { plays: {} }
	const [spotifyHtml, kworbHtml, top] = await Promise.all([
		page(`https://open.spotify.com/artist/${spotifyId}`),
		page(`https://kworb.net/spotify/artist/${spotifyId}_songs.html`),
		catalog.getArtistTop(artistId, 50).catch(() => [])
	])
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
	const value = { listeners: spotify.listeners, plays }
	if (spotifyHtml) stats.set(artistId, { value, at: Date.now() })
	return value
}
