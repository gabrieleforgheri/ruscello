/** Testo di un brano, sincronizzato quando si riesce.
 *
 *  Deezer ne ha molti gia' riga per riga (lucida li restituisce cosi'), ma non
 *  per tutti, e per parecchi ha solo il testo piatto. Quando manca si chiede a
 *  LRCLIB, un archivio pubblico di file .lrc: niente chiave, niente
 *  registrazione. Fra i due vince sempre chi ha i tempi. */

import { param } from './db.ts'
import { fetchTrack } from './deezer.ts'
import { baseTitle } from './rank.ts'

export type Line = { text: string; startTimeMs?: number }
export type Lrc = { lines: Line[]; synced: boolean }

const EMPTY: Lrc = { lines: [], synced: false }

const synced = (lines: Line[]) => lines.some((l) => l.startTimeMs !== undefined)
const made = (lines: Line[]): Lrc => ({ lines, synced: synced(lines) })

/** Un testo cercato si riguarda: un client lo richiede a ogni riproduzione, e
 *  chi ascolta un album rifa' la stessa domanda dodici volte. */
const memo = new Map<string, { at: number; lrc: Lrc }>()

/* ---------- .lrc ---------- */

const STAMP = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g

/** Un file .lrc e' una riga per verso, preceduta da uno o piu' tempi. Le righe
 *  di intestazione ([ar:...], [length:...]) non ne hanno e si buttano. */
export function parseLrc(text: string): Line[] {
	const lines: Line[] = []
	for (const raw of text.split('\n')) {
		const stamps = [...raw.matchAll(STAMP)]
		if (!stamps.length) continue
		const body = raw.replace(STAMP, '').trim()
		for (const [, min, sec] of stamps)
			lines.push({ text: body, startTimeMs: Math.round((Number(min) * 60 + Number(sec.replace(':', '.'))) * 1000) })
	}
	return lines.sort((a, b) => a.startTimeMs! - b.startTimeMs!)
}

/* ---------- LRCLIB ---------- */

type LrclibHit = { syncedLyrics?: string | null; plainLyrics?: string | null; duration?: number; instrumental?: boolean }

const pick = (hit: LrclibHit | undefined): Lrc | undefined => {
	if (!hit || hit.instrumental) return undefined
	if (hit.syncedLyrics) return made(parseLrc(hit.syncedLyrics))
	if (hit.plainLyrics) return made(hit.plainLyrics.split('\n').map((text) => ({ text })))
	return undefined
}

/** Un archivio pubblico che non ci deve niente: se tarda, il brano parte lo
 *  stesso e il testo semplicemente non c'e'. */

async function lrclib<T>(path: string, params: Record<string, string | undefined>): Promise<T | undefined> {
	const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])
	// "not found" answers undefined; a timeout, a network error or a 5xx throws, so that
	// lyricsFor can tell "LRCLIB has none" from "LRCLIB could not be asked"
	const res = await fetch(`https://lrclib.net/api/${path}?${query}`, {
		headers: { 'User-Agent': 'ruscello' },
		signal: AbortSignal.timeout(param('lrclibTimeoutMs'))
	})
	if (res.status === 404) return undefined
	if (!res.ok) throw new Error(`lrclib ${res.status}`)
	return (await res.json()) as T
}

/** Quanto puo' sbagliare la durata perche' sia la stessa incisione: oltre,
 *  i tempi vanno alla deriva a meta' canzone. */

async function fromLrclib(track: Track): Promise<Lrc | undefined> {
	const title = track.title
	const bare = baseTitle(track.title)
	// prima la corrispondenza esatta, che LRCLIB da' gia' allineata alla durata
	for (const name of title === bare ? [title] : [title, bare]) {
		const hit = pick(
			await lrclib<LrclibHit>('get', {
				artist_name: track.artist,
				track_name: name,
				album_name: track.album,
				duration: track.duration ? String(track.duration) : undefined
			})
		)
		if (hit?.synced) return hit
	}
	// poi la ricerca, dove le incisioni sono tante: si prende quella che dura
	// come la nostra, se no i versi arrivano in ritardo
	const found = await lrclib<LrclibHit[]>('search', { artist_name: track.artist, track_name: bare })
	const near = (found ?? [])
		.filter((h) => h.syncedLyrics && (!track.duration || Math.abs((h.duration ?? 0) - track.duration) <= param('lyricsDriftSeconds')))
		.map(pick)
	return near.find((l) => l?.synced)
}

/* ---------- Deezer ---------- */

async function fromDeezer(deezerId: string): Promise<Lrc | undefined> {
	const track = await fetchTrack(deezerId)
	const lines = track?.lyrics?.lines ?? []
	return lines.length ? made(lines) : undefined
}

type Track = { deezerId: string; title: string; artist: string; album?: string; duration?: number }

/** Il testo migliore che si trova: sincronizzato se esiste da qualche parte,
 *  altrimenti piatto, altrimenti niente. */
export async function lyricsFor(track: Track): Promise<Lrc> {
	const hit = memo.get(track.deezerId)
	if (hit && Date.now() - hit.at < param('lyricsMemoMinutes') * 60_000) return hit.lrc
	// a lookup that failed (Deezer account down, LRCLIB slow) is not "no lyrics": remembered
	// like one, it hid that track's lyrics for the whole memo time
	let failed = false
	const miss = () => {
		failed = true
		return undefined
	}
	const deezer = await fromDeezer(track.deezerId).catch(miss)
	// LRCLIB si interroga solo se Deezer non ha i tempi: quasi sempre li ha, e
	// sono quelli dell'incisione che stiamo per suonare
	const lrc = deezer?.synced ? deezer : ((await fromLrclib(track).catch(miss)) ?? deezer ?? EMPTY)
	if (!failed || lrc.synced) {
		memo.set(track.deezerId, { at: Date.now(), lrc })
		if (memo.size > param('lyricsMemoMax')) memo.delete(memo.keys().next().value!)
	}
	return lrc
}
