import Deezer from 'lucida/streamers/deezer'
import { DeezerFormat } from 'lucida/streamers/deezer/parse.js'
import type { Track, TrackGetByUrlResponse } from 'lucida/types'
import { pipeline, type Readable, type Transform } from 'node:stream'
import { accountArl, listAccounts, updateAccountStatus, getSetting, param, type Account } from './db.ts'
import { isQuality, type Quality } from './quality.ts'
import { checkExit } from './uscita.ts'

type Pooled = {
	id: number
	name: string
	client: Deezer
	loggedIn: boolean
	failures: number
	/** I formati che l'account offre davvero, fotografati al login. Serve
	 *  perche' limitare la qualita' restringe `availableFormats` del client:
	 *  senza questa copia, dopo una richiesta a 320 il FLAC sparirebbe per
	 *  sempre e nessuno potrebbe piu' chiedere il lossless. */
	formats: Set<DeezerFormat>
	premium: boolean
	/** token for Deezer's GraphQL API (pipe), with its expiry in ms; one login at a time */
	jwt?: { value: string; exp: number }
	jwtLogin?: Promise<string>
}

const pool = new Map<number, Pooled>()
let cursor = 0

/** Ricostruisce il pool dagli account abilitati. Idempotente: i client gia'
 *  loggati vengono riusati, cosi' l'admin puo' salvare senza buttare le sessioni. */
export async function reloadPool() {
	const wanted = listAccounts().filter((a) => a.enabled)
	for (const id of pool.keys()) if (!wanted.some((a) => a.id === id)) pool.delete(id)
	for (const account of wanted) {
		if (pool.has(account.id)) {
			pool.get(account.id)!.name = account.name
			continue
		}
		pool.set(account.id, {
			id: account.id,
			name: account.name,
			client: new Deezer({ arl: accountArl(account) }),
			loggedIn: false,
			failures: 0,
			formats: new Set(),
			premium: false
		})
	}
	await Promise.all([...pool.values()].map((p) => ensureLogin(p).catch(() => {})))
}

async function ensureLogin(p: Pooled) {
	if (p.loggedIn) return p
	await p.client.login('', '') // con arl impostato lucida fa login via cookie
	const info = await p.client.getAccountInfo()
	if (!info.valid) throw new Error('ARL non valido')
	p.loggedIn = true
	p.failures = 0
	p.formats = new Set(p.client.availableFormats)
	p.premium = !!info.premium
	updateAccountStatus(p.id, info.premium ? 'ok (premium)' : 'ok (free)', info.country ?? null, !!info.premium)
	return p
}

/** Il formato Deezer che serve per una qualita'; MP3 128 ce l'hanno tutti. */
const FORMAT: Record<Quality, DeezerFormat | undefined> = {
	flac: DeezerFormat.FLAC,
	mp3_320: DeezerFormat.MP3_320,
	mp3_128: undefined
}

/** Ordine di tentativo: round robin sugli account abilitati (impostazione di
 *  default), oppure sempre dal primo. In entrambi i casi si prosegue col
 *  successivo se uno fallisce. Per uno stream, prima il gruppo giusto e poi
 *  gli altri, col round robin dentro ciascuno: chi chiede 320 o FLAC passa
 *  prima dagli account che li hanno (un free darebbe 128 mentre il premium
 *  c'e'), chi chiede 128 prima dai free, per lasciare liberi i premium. */
export function candidates(quality?: Quality, all = [...pool.values()]): Pooled[] {
	if (all.length === 0) return []
	if (getSetting('accountStrategy') !== 'first-available') {
		cursor = (cursor + 1) % all.length
		all = [...all.slice(cursor), ...all.slice(0, cursor)]
	}
	if (!quality) return all
	// 128 lo danno tutti: "adatto" vuol dire senza 320, cioe' free
	const fits = quality === 'mp3_128' ? (p: Pooled) => !p.formats.has(DeezerFormat.MP3_320) : (p: Pooled) => p.formats.has(FORMAT[quality]!)
	return [...all.filter(fits), ...all.filter((p) => !fits(p))]
}

export class NoAccountError extends Error {
	constructor() {
		super('Nessun account Deezer configurato o funzionante')
	}
}

/** The song is missing, in the account's country or everywhere: the account is fine. */
export const songError = (err: unknown) => /^Track not available|No song data/.test((err as Error)?.message ?? '')

async function withAccount<T>(fn: (client: Deezer, account: Pooled) => Promise<T>, quality?: Quality, avoid?: number): Promise<T> {
	// `avoid` last: a slow download starts again from another account when one has the same quality
	const tried = candidates(quality).sort((a, b) => Number(a.id === avoid) - Number(b.id === avoid))
	if (tried.length === 0) throw new NoAccountError()
	let last: unknown
	for (const p of tried) {
		try {
			await ensureLogin(p)
			return await fn(p.client, p)
		} catch (err) {
			last = err
			// the next account may be in a country that has it; this one keeps its session and status
			if (songError(err)) continue
			p.failures++
			p.loggedIn = false
			updateAccountStatus(p.id, `errore: ${(err as Error).message}`.slice(0, 200), null, false)
			// maybe it is the server's IP that is blocked, not the account
			void checkExit()
		}
	}
	throw last instanceof Error ? last : new NoAccountError()
}

/** lucida sceglie sempre il formato migliore che l'account permette, cioe' FLAC
 *  su un account premium: ~37 MB per una canzone. Su un collegamento remoto e'
 *  troppo, quindi togliamo dai formati disponibili quelli sopra la qualita'
 *  richiesta e lucida ricade su quello sotto.
 *  Va fatto subito prima di getStream(): ogni login o rinnovo di sessione
 *  ripopola `availableFormats` dalla risposta di Deezer. */
function capQuality(account: Pooled, quality: Quality) {
	const allowed: DeezerFormat[] = {
		flac: [DeezerFormat.MP3_320, DeezerFormat.FLAC],
		mp3_320: [DeezerFormat.MP3_320],
		mp3_128: []
	}[quality]
	// Si interseca con i formati veri dell'account, non con l'insieme corrente
	// che una richiesta precedente puo' aver gia' ristretto.
	// MP3_128 non serve nell'insieme: e' il ripiego di lucida quando non trova altro.
	account.client.availableFormats = new Set(allowed.filter((f) => account.formats.has(f)))
}

export type DeezerStream = {
	stream: NodeJS.ReadableStream
	mimeType: string
	sizeBytes?: number
	/** Quella consegnata davvero: da un account free e' 128 anche se si chiede FLAC. */
	quality: Quality
	account: string
	accountId: number
}

const GW = 'https://www.deezer.com/ajax/gw-light.php'

/** lucida non dice quanto pesa lo stream, e senza un Content-Length un client
 *  riceve una risposta chunked: con l'MP3 tira a indovinare dal bitrate e parte
 *  lo stesso, col FLAC spesso non parte proprio. La dimensione la sa Deezer, e
 *  gliela chiediamo con la stessa API che usa lucida, riusando i suoi header e
 *  il suo token (campi pubblici del client). */
async function gw<T>(client: Deezer, method: string, body: unknown): Promise<T | undefined> {
	const url = `${GW}?${new URLSearchParams({
		method,
		input: '3',
		api_version: '1.0',
		api_token: client.apiToken ?? '',
		cid: String(Math.floor(Math.random() * 1e9))
	})}`
	const res = await fetch(url, { method: 'POST', headers: client.headers, body: JSON.stringify(body) })
	return ((await res.json()) as { results?: T })?.results
}

export type DeezerWordLine = { start: number; end: number; words: { start: number; end: number; word: string }[] }

// the lines come along as a check: Deezer's words can be shifted (Coldplay "Yellow", 55 s late)
const WORDS = 'query W($id: String!) { track(trackId: $id) { lyrics { synchronizedLines { line milliseconds } synchronizedWordByWordLines { start end words { start end word } } } } }'

function pipeJwt(p: Pooled): Promise<string> {
	if (p.jwt && p.jwt.exp - Date.now() > 60_000) return Promise.resolve(p.jwt.value)
	p.jwtLogin ??= pipeLogin(p).finally(() => (p.jwtLogin = undefined))
	return p.jwtLogin
}

async function pipeLogin(p: Pooled): Promise<string> {
	// the account's cookies (arl, sid) from lucida's login
	const res = await fetch('https://auth.deezer.com/login/arl?jo=p&rto=c&i=c', { method: 'POST', headers: p.client.headers, signal: AbortSignal.timeout(param('wordLyricsTimeoutMs')) })
	const { jwt } = (await res.json()) as { jwt?: string }
	if (!jwt) throw new Error(`deezer jwt ${res.status}`)
	p.jwt = { value: jwt, exp: JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString()).exp * 1000 }
	return jwt
}

/** Word-timed lyrics live in Deezer's GraphQL API (pipe), and only for premium
 *  accounts: a free one gets "not available with your offer", so without one
 *  nothing is asked. Akamai drops pipe requests without a browser's headers:
 *  lucida's are sent. */
export type DeezerWords = { words: DeezerWordLine[]; lines: { line: string; milliseconds: number }[] }

export async function wordLyrics(deezerId: string): Promise<DeezerWords | undefined> {
	const p = [...pool.values()].find((x) => x.loggedIn && x.premium)
	if (!p) return undefined
	const res = await fetch('https://pipe.deezer.com/api', {
		method: 'POST',
		headers: { ...p.client.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${await pipeJwt(p)}` },
		body: JSON.stringify({ query: WORDS, variables: { id: String(deezerId) } }),
		signal: AbortSignal.timeout(param('wordLyricsTimeoutMs'))
	})
	if (!res.ok) throw new Error(`deezer pipe ${res.status}`)
	const body = (await res.json()) as { data?: { track?: { lyrics?: { synchronizedWordByWordLines?: DeezerWordLine[] | null; synchronizedLines?: DeezerWords['lines'] | null } | null } } }
	const lyrics = body.data?.track?.lyrics
	const words = lyrics?.synchronizedWordByWordLines
	return words?.length ? { words, lines: Array.isArray(lyrics?.synchronizedLines) ? lyrics.synchronizedLines : [] } : undefined
}

async function trackData(client: Deezer, deezerId: string | number) {
	const data = await gw<Record<string, unknown>>(client, 'song.getData', { sng_id: String(deezerId) })
	// an expired token answers an error with empty results: no sizes, not a song with none
	if (!data?.SNG_ID) return undefined
	// stessa regola di lucida: una traccia sostituita porta i suoi pesi
	return (data.FALLBACK as Record<string, unknown>) ?? data
}

export type TrackArtist = { id: string; name: string }

/** Tutti gli artisti di molti brani in una chiamata. L'API pubblica li da'
 *  solo brano per brano (/track/{id}); nelle tracklist e nei risultati di
 *  ricerca c'e' solo il primo, e "s!r!" di thasup con Lazza e Sfera Ebbasta
 *  risultava di thasup e basta. */
export async function trackArtists(deezerIds: string[]): Promise<Map<string, TrackArtist[]>> {
	const out = new Map<string, TrackArtist[]>()
	for (let i = 0; i < deezerIds.length; i += 100) {
		const chunk = deezerIds.slice(i, i + 100)
		const res = await withAccount((client) =>
			gw<{ data?: { SNG_ID: string; ARTISTS?: { ART_ID: string; ART_NAME: string }[] }[] }>(client, 'song.getListData', {
				SNG_IDS: chunk
			})
		)
		for (const song of res?.data ?? [])
			if (song.ARTISTS?.length)
				out.set(String(song.SNG_ID), song.ARTISTS.map((a) => ({ id: String(a.ART_ID), name: String(a.ART_NAME) })))
	}
	return out
}

/** Riproduce la scelta di formato di lucida (FLAC, poi MP3 320, poi MP3 128)
 *  sull'insieme gia' limitato, cosi' la dimensione e la qualita' che
 *  dichiariamo sono quelle del formato che verra' davvero consegnato. Senza i
 *  dati del brano si guarda solo cosa permette l'account. */
export function expected(allowed: Set<DeezerFormat>, data?: Record<string, unknown>): { quality: Quality; size?: number } {
	const size = (field: string) => (data ? Number(data[field]) || 0 : -1)
	if (allowed.has(DeezerFormat.FLAC) && size('FILESIZE_FLAC')) return { quality: 'flac', size: size('FILESIZE_FLAC') }
	if (allowed.has(DeezerFormat.MP3_320) && size('FILESIZE_MP3_320')) return { quality: 'mp3_320', size: size('FILESIZE_MP3_320') }
	return { quality: 'mp3_128', size: size('FILESIZE_MP3_128') }
}

/** Metadati completi + testo (anche sincronizzato) di una traccia. */
export async function fetchTrack(deezerId: string | number): Promise<Track> {
	return withAccount(async (client) => {
		const res = (await client.getByUrl(
			`https://www.deezer.com/track/${deezerId}`
		)) as TrackGetByUrlResponse
		return res.metadata
	})
}

/** lucida pipes the response into the decryption with 'error' handlers that throw: a connection
 *  dropped halfway was an uncaught exception, and the whole server went down. Same two streams,
 *  joined by `pipeline`: an error arrives on the decrypted one, and closing it closes the response. */
export function safeStream(decrypted: Transform): Transform {
	let source: Readable | undefined
	decrypted.once('unpipe', (src: Readable) => (source = src))
	decrypted.emit('close') // makes pipe() let go: the only way to reach the source from here
	decrypted.removeAllListeners('error')
	if (!source) throw new Error('lucida: stream without its source')
	source.removeAllListeners('error')
	pipeline(source, decrypted, () => {}) // whoever reads `decrypted` gets its error
	return decrypted
}

/** Stream decriptato dal primo account che risponde, nella qualita' chiesta. */
export async function fetchStream(deezerId: string | number, quality: Quality, avoid?: number): Promise<DeezerStream> {
	return withAccount(async (client, account) => {
		// la dimensione si chiede prima di aprire lo stream, cosi' la risposta
		// puo' partire subito con il Content-Length giusto. Both calls at once: one round trip
		// less (~120 ms through the VPN) before every cold song's first byte
		const [res, first] = await Promise.all([
			client.getByUrl(`https://www.deezer.com/track/${deezerId}`) as Promise<TrackGetByUrlResponse>,
			trackData(client, deezerId).catch(() => undefined)
		])
		// lucida may have renewed the session meanwhile: once more with the new token
		const data = first ?? (await trackData(client, deezerId).catch(() => undefined))
		capQuality(account, quality)
		const { quality: delivered, size } = expected(client.availableFormats, data)
		const { stream, mimeType } = await res.getStream()
		return { stream: safeStream(stream as Transform), mimeType, sizeBytes: size && size > 0 ? size : undefined, quality: delivered, account: account.name, accountId: account.id }
	}, quality, avoid)
}

/** Verifica un ARL senza aggiungerlo al pool (usata dalla pagina admin). */
export async function checkArl(arl: string) {
	const client = new Deezer({ arl })
	await client.login('', '')
	return client.getAccountInfo()
}

/** Qualita' predefinita del server: vale quando il client non chiede niente. */
export function defaultQuality(): Quality {
	const configured = getSetting('preferredQuality')
	return isQuality(configured) ? configured : 'mp3_320'
}

export function poolStatus(accounts: Account[]) {
	return accounts.map((a) => ({
		...a,
		arl_enc: undefined,
		live: pool.get(a.id)?.loggedIn ?? false,
		failures: pool.get(a.id)?.failures ?? 0
	}))
}
