import { getDb, param } from './db.ts'
import { recordPlay } from './library.ts'
import { cached, withArtists, type CAlbum, type CTrack } from './catalog.ts'

/** Chi sta ascoltando cosa, e quando un ascolto conta.
 *
 *  Decide il server, con la stessa regola per ogni client: un brano conta se
 *  ha suonato almeno `scrobbleAfterPercent` della sua durata o
 *  `scrobbleAfterMinutes` (per default meta' o 4 minuti, la regola di
 *  last.fm), pause escluse. Lo scrobble finale dei client (submission=true) non conta:
 *  ognuno lo manda con la sua soglia, e un brano sentito a meta' spariva.
 *
 *  Cosa suona lo dicono, dal piu' al meno preciso:
 *  - `reportPlayback` (OpenSubsonic): posizione, pausa e ripresa;
 *  - l'annuncio "sto riproducendo" (scrobble con submission=false): Feishin e
 *    molti altri scaricano in anticipo il brano dopo, e dagli stream sembrava
 *    che si stesse gia' ascoltando quello. Per i client che annunciano gli
 *    stream servono solo a sapere qualita', cache e IP;
 *  - per gli altri, lo stream. */

export type Live = {
	userId: number
	username: string
	trackId: string
	duration: number
	client?: string
	device?: string
	quality: string
	from: 'cache' | 'deezer'
	ip?: string
	/** yG Music's private session: shown in "listening now", never a listen */
	private?: boolean
	/** Punto del brano (ms) all'istante `mark`: da li' avanza, se non in pausa. */
	pos: number
	mark: number
	paused: boolean
	/** Ms suonati prima di `mark`. */
	played: number
	settled: boolean
	timer?: NodeJS.Timeout
}

// ponytail: solo in memoria, un riavvio azzera "in ascolto ora" e perde il
// brano in corso; lo storico vero e' in `listens`.
const live = new Map<number, Live>()
/** Client che dicono cosa suona: per loro lo stream non cambia brano. */
const announcers = new Set<string>()
type Heard = Pick<Live, 'client' | 'device' | 'quality' | 'from' | 'ip' | 'private'>
/** Gli ultimi stream di ogni utente, per brano: da li' qualita' e IP. */
const heard = new Map<number, Map<string, Heard>>()
/** Una pausa piu' lunga chiude il brano: conta quello che ha suonato fin li'. */

const key = (userId: number, client?: string) => `${userId}|${client ?? ''}`
const position = (l: Live, now: number) => l.pos + (l.paused ? 0 : now - l.mark)
const played = (l: Live, now: number) => l.played + (l.paused ? 0 : now - l.mark)
const enough = (l: Live, now: number) =>
	played(l, now) >= Math.min(l.duration * 10 * param('scrobbleAfterPercent'), param('scrobbleAfterMinutes') * 60_000)
/** Il brano in corso non e' finito: una richiesta sullo stesso brano e' lui. */
const running = (l: Live | undefined, trackId: string, now: number) =>
	l?.trackId === trackId && !l.settled && position(l, now) < l.duration * 1000

export function recordListen(
	userId: number,
	entityId: string,
	at: number,
	source: 'stream' | 'maloja',
	client?: string,
	quality?: string
) {
	getDb()
		.prepare('INSERT INTO listens (user_id, entity_id, at, client, quality, source) VALUES (?, ?, ?, ?, ?, ?)')
		.run(userId, entityId, at, client ?? null, quality ?? null, source)
	// le classifiche artisti contano anche i featuring: la lista completa degli
	// artisti si impara adesso, una volta, se la cache non ce l'ha
	const track = cached<CTrack>(entityId, true)
	if (track && !track.artists) withArtists([track]).catch(() => {})
}

function settle(l: Live, now: number) {
	if (l.settled) return
	l.settled = true
	clearTimeout(l.timer)
	if (!enough(l, now) || l.private) return
	recordListen(l.userId, l.trackId, now - played(l, now), 'stream', l.client, l.quality || undefined)
	recordPlay(l.userId, l.trackId)
}

/** Si chiude da solo a fine brano, o dopo una pausa troppo lunga. */
function schedule(l: Live) {
	clearTimeout(l.timer)
	const wait = l.paused ? param('pauseMaxMinutes') * 60_000 : l.duration * 1000 - l.pos + param('graceSeconds') * 1000
	l.timer = setTimeout(() => settle(l, Date.now()), wait)
	l.timer.unref()
}

/** Ogni `stream`. Le richieste successive dello stesso brano (Range, seek)
 *  non sono un nuovo ascolto. */
export function streamed(
	user: { id: number; username: string },
	track: CTrack,
	{ offset = 0, ahead = false, ...info }: Heard & { offset?: number; ahead?: boolean },
	now = Date.now()
) {
	const mine = heard.get(user.id) ?? new Map<string, Heard>()
	mine.delete(track.id) // reinserito in fondo: l'ordine della Map e' l'eta'
	mine.set(track.id, info)
	if (mine.size > param('heardMax')) mine.delete(mine.keys().next().value!)
	heard.set(user.id, mine)
	// saved on the phone before it plays (yG Music songs ahead and downloads):
	// quality and IP are kept for when it is announced, it is not playing yet
	if (ahead) return

	const cur = live.get(user.id)
	if (running(cur, track.id, now)) {
		Object.assign(cur!, info) // un Range, o lo stream arrivato dopo l'annuncio
		return
	}
	// lo stesso brano, dopo una pausa piu' lunga del brano: il client lo
	// riprende senza annunciarlo di nuovo. Un brano diverso e' un precaricamento.
	if (announcers.has(key(user.id, info.client)) && cur?.trackId !== track.id) return
	begin(user, track, info, now, offset)
}

const known = (userId: number, trackId: string, client?: string, device?: string): Heard =>
	heard.get(userId)?.get(trackId) ?? { client, device, quality: '', from: 'cache' }

/** Ogni `scrobble` con submission=false: questo brano e' partito adesso. */
export function announced(
	user: { id: number; username: string },
	track: CTrack,
	client: string | undefined,
	device: string | undefined,
	now = Date.now(),
	priv = false
) {
	announcers.add(key(user.id, client))
	// lo stesso annuncio ripetuto a brano in corso non lo fa ripartire
	if (running(live.get(user.id), track.id, now)) return
	begin(user, track, { ...known(user.id, track.id, client, device), private: priv }, now)
}

/** Ogni `reportPlayback`: a che punto e' il brano, e se suona. */
export function reported(
	user: { id: number; username: string },
	track: CTrack,
	positionMs: number,
	state: string,
	client: string | undefined,
	device: string | undefined,
	now = Date.now(),
	priv = false
) {
	announcers.add(key(user.id, client))
	const playing = state === 'playing' || state === 'starting'
	const cur = live.get(user.id)
	if (!running(cur, track.id, now)) {
		if (playing) begin(user, track, { ...known(user.id, track.id, client, device), private: priv }, now, positionMs / 1000)
		return
	}
	const l = cur!
	if (priv) l.private = true
	l.played = played(l, now)
	l.pos = Math.max(0, positionMs)
	l.mark = now
	l.paused = !playing
	if (state === 'stopped') settle(l, now)
	else schedule(l)
}

function begin(user: { id: number; username: string }, track: CTrack, info: Heard, now: number, offset = 0) {
	const cur = live.get(user.id)
	if (cur) settle(cur, now)
	const duration = track.duration || param('fallbackDurationSeconds')
	const next: Live = {
		userId: user.id,
		username: user.username,
		trackId: track.id,
		duration,
		...info,
		pos: Math.min(Math.max(0, offset), duration) * 1000,
		mark: now,
		paused: false,
		played: 0,
		settled: false
	}
	schedule(next)
	live.set(user.id, next)
}

/** Chi ha chiesto un brano che, a quest'ora, starebbe ancora suonando. Non si
 *  sa se l'ha messo in pausa: l'avanzamento e' una stima. */
export function nowPlaying(now = Date.now()) {
	return [...live.values()]
		.filter((l) => !l.settled && !l.paused && position(l, now) < l.duration * 1000 + param('graceSeconds') * 1000)
		.map((l) => {
			// da dove sarebbe partito, per mostrare l'avanzamento
			const start = now - position(l, now)
			const t = cached<CTrack>(l.trackId, true)
			return {
				userId: l.userId,
				username: l.username,
				trackId: l.trackId,
				title: t?.title ?? l.trackId,
				artist: t?.artist ?? '',
				artistId: t?.artistId,
				album: t?.album ?? '',
				albumId: t?.albumId,
				cover: t?.cover ?? (t?.albumId ? cached<CAlbum>(t.albumId, true)?.cover : undefined),
				start,
				duration: l.duration,
				elapsed: Math.min(l.duration, Math.round((now - start) / 1000)),
				client: l.client,
				device: l.device,
				quality: l.quality,
				from: l.from,
				ip: l.ip
			}
		})
}

/** A deleted user: what they were playing is not a listen any more. */
export function forget(userId: number) {
	clearTimeout(live.get(userId)?.timer)
	live.delete(userId)
	heard.delete(userId)
	for (const k of announcers) if (k.startsWith(`${userId}|`)) announcers.delete(k)
}

/** Solo per i test. */
export function _reset() {
	for (const l of live.values()) clearTimeout(l.timer)
	live.clear()
	announcers.clear()
	heard.clear()
}

/** "Recently played" in yG Music, like Spotify's: the user's own listens, newest first, with
 *  real dates only (the ones rebuilt from old play counts all carry the same fake date). */
export function history(userId: number, limit = param('historyMax')): { id: string; at: number }[] {
	return getDb()
		.prepare(`SELECT entity_id AS id, at FROM listens WHERE user_id = ? AND source != 'plays' AND entity_id LIKE 'tr-%' ORDER BY at DESC LIMIT ?`)
		.all(userId, limit) as { id: string; at: number }[]
}
