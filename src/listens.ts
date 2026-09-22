import { getDb } from './db.ts'
import { cached, withArtists, type CAlbum, type CTrack } from './catalog.ts'

/** Chi sta ascoltando cosa, e quando un ascolto conta.
 *
 *  Vale lo scrobble del client. Ma non tutti i client lo mandano, quindi anche
 *  lo stream diventa un ascolto, se lo scrobble non arriva: quando parte il
 *  brano dopo (o finisce il tempo del brano) e il precedente e' andato avanti
 *  almeno meta' della sua durata o 4 minuti, la regola di last.fm. Un client
 *  che ha fatto scrobble almeno una volta e' uno che li manda: i suoi stream
 *  non contano mai da soli, altrimenti un brano saltato diventerebbe un
 *  ascolto. */

export type Live = {
	userId: number
	username: string
	trackId: string
	start: number
	duration: number
	client?: string
	device?: string
	quality: string
	from: 'cache' | 'deezer'
	ip?: string
	scrobbled: boolean
	settled: boolean
	timer?: NodeJS.Timeout
}

// ponytail: solo in memoria, un riavvio azzera "in ascolto ora" e dimentica
// quali client fanno scrobble; lo storico vero e' in `listens`.
const live = new Map<number, Live>()
const scrobblers = new Set<string>()
const GRACE = 30_000
const FALLBACK_DURATION = 240

const key = (userId: number, client?: string) => `${userId}|${client ?? ''}`
const enough = (l: Live, now: number) => now - l.start >= Math.min(l.duration * 500, 240_000)

export function recordListen(
	userId: number,
	entityId: string,
	at: number,
	source: 'scrobble' | 'stream' | 'maloja',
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
	if (!l.scrobbled && !scrobblers.has(key(l.userId, l.client)) && enough(l, now))
		recordListen(l.userId, l.trackId, l.start, 'stream', l.client, l.quality)
}

/** Ogni `stream`. Le richieste successive dello stesso brano (Range, seek)
 *  non sono un nuovo ascolto. */
export function streamed(
	user: { id: number; username: string },
	track: CTrack,
	info: Pick<Live, 'client' | 'device' | 'quality' | 'from' | 'ip'>,
	now = Date.now()
) {
	const cur = live.get(user.id)
	if (cur && cur.trackId === track.id && now - cur.start < cur.duration * 1000) {
		cur.ip = info.ip
		return
	}
	if (cur) settle(cur, now)
	const next: Live = {
		userId: user.id,
		username: user.username,
		trackId: track.id,
		start: now,
		duration: track.duration || FALLBACK_DURATION,
		...info,
		scrobbled: false,
		settled: false
	}
	next.timer = setTimeout(() => settle(next, Date.now()), next.duration * 1000 + GRACE)
	next.timer.unref()
	live.set(user.id, next)
}

/** Ogni `scrobble` con submission=true. `time` e' quello dichiarato dal client
 *  (gli scrobble fatti offline arrivano dopo, con la loro ora). */
export function scrobbled(userId: number, trackId: string, time: number | undefined, client?: string, now = Date.now()) {
	scrobblers.add(key(userId, client))
	const cur = live.get(userId)
	if (cur?.trackId === trackId) cur.scrobbled = true
	const at = time && time > 0 && time <= now + 60_000 ? time : now
	recordListen(userId, trackId, at, 'scrobble', client, cur?.trackId === trackId ? cur.quality : undefined)
}

/** Chi ha chiesto un brano che, a quest'ora, starebbe ancora suonando. Non si
 *  sa se l'ha messo in pausa: l'avanzamento e' una stima. */
export function nowPlaying(now = Date.now()) {
	return [...live.values()]
		.filter((l) => now - l.start < l.duration * 1000 + GRACE)
		.map((l) => {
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
				start: l.start,
				duration: l.duration,
				elapsed: Math.min(l.duration, Math.round((now - l.start) / 1000)),
				client: l.client,
				device: l.device,
				quality: l.quality,
				from: l.from,
				ip: l.ip
			}
		})
}

/** Solo per i test. */
export function _reset() {
	for (const l of live.values()) clearTimeout(l.timer)
	live.clear()
	scrobblers.clear()
}
