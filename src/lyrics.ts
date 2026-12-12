/** Testo di un brano, sincronizzato quando si riesce.
 *
 *  Deezer ne ha molti gia' riga per riga (lucida li restituisce cosi'), ma non
 *  per tutti, e per parecchi ha solo il testo piatto. Quando manca si chiede a
 *  LRCLIB, un archivio pubblico di file .lrc: niente chiave, niente
 *  registrazione. Fra i due vince sempre chi ha i tempi. */

import { setTimeout as sleep } from 'node:timers/promises'
import { getSetting, param } from './db.ts'
import { fetchTrack, wordLyrics } from './deezer.ts'
import { baseTitle } from './rank.ts'

export type Word = { text: string; startMs: number; endMs: number }
/** endTimeMs and words only from a word-timed source (Deezer premium, lrcmux). */
export type Line = { text: string; startTimeMs?: number; endTimeMs?: number; words?: Word[] }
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

/* ---------- parola per parola ---------- */

/** Both sources send words with or without a trailing space: trimmed, and the
 *  line is them joined by one space.
 *  ponytail: a space between every word, wrong for scripts without spaces (CJK). */
export function wordLine(words: Word[]): Line | undefined {
	// both sources are outside data: only strings and real numbers reach the responses
	const ws = words
		.filter((w) => typeof w.text === 'string' && Number.isFinite(w.startMs) && Number.isFinite(w.endMs))
		.map((w) => ({ text: w.text.trim(), startMs: w.startMs, endMs: w.endMs }))
		.filter((w) => w.text)
	if (!ws.length) return undefined
	return { text: ws.map((w) => w.text).join(' '), startTimeMs: ws[0]!.startMs, endTimeMs: ws.at(-1)!.endMs, words: ws }
}

/** A line's start, as the synced lines (one per line) give it: the reference the words are checked against. */
export type Cue = { text: string; ms: number }

const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Do the word timings belong to this recording and this text? Each line is paired,
 *  in order and a few lines ahead at most, with a reference line of the same text (or
 *  the first of two the words join: "I look around and" + "Sin City's cold…"). Half the
 *  lines must pair, and their median gap stay within wordLyricsMaxOffsetMs. Deezer gave
 *  Coldplay "Yellow" 55 s late and Lucio Dalla "Caruso" in Spanish, while its lines were
 *  right. Without a reference there is nothing to say. */
export function agrees(lines: Line[], cues: Cue[]): boolean {
	const ref = cues.map((c) => ({ k: key(c.text), ms: c.ms })).filter((c) => c.k && Number.isFinite(c.ms))
	if (!ref.length) return true
	const timed = lines.filter((l) => l.startTimeMs !== undefined)
	let from = 0
	const gaps: number[] = []
	for (const l of timed) {
		const k = key(l.text)
		const i = ref.findIndex((c, n) => n >= from && n <= from + LOOKAHEAD && k && (k === c.k || k.startsWith(c.k) || c.k.startsWith(k)))
		if (i < 0) continue
		gaps.push(Math.abs(l.startTimeMs! - ref[i]!.ms))
		from = i + 1
	}
	if (gaps.length * 2 < timed.length) return false
	gaps.sort((a, b) => a - b)
	return gaps[gaps.length >> 1]! <= param('wordLyricsMaxOffsetMs')
}

/** how far ahead a line looks for its pair: lines the other text lacks are skipped, a
 *  chorus far ahead is not reached */
const LOOKAHEAD = 4

/** The words and, apart, Deezer's own synced lines: the check for lrcmux too. */
async function fromDeezerWords(deezerId: string): Promise<{ lrc?: Lrc; cues: Cue[] }> {
	const got = await wordLyrics(deezerId)
	const cues = (got?.lines ?? []).filter((l) => typeof l.line === 'string').map((l) => ({ text: l.line, ms: Number(l.milliseconds) }))
	const lines = got?.words
		.map((l) => (Array.isArray(l.words) ? wordLine(l.words.map((w) => ({ text: w.word, startMs: w.start, endMs: w.end }))) : undefined))
		.filter((l) => l !== undefined)
	return { lrc: lines?.length && agrees(lines, cues) ? made(lines) : undefined, cues }
}

type LrcmuxLine = { text: string; start: number; end: number; words?: { text: string; start: number; end: number }[] | null }
type LrcmuxHit = { track?: { duration?: number }; meta?: { level?: string }; lines?: LrcmuxLine[] }

/** lrcmux.dev, a public aggregator (Deezer, KuGou), asked by ISRC. Its timings
 *  must belong to our recording: the track it found lasts as ours and the last
 *  word ends before ours does, else the words drift (as with LRCLIB). */
export async function fromLrcmux(track: Track, cues: Cue[] = []): Promise<Lrc | undefined> {
	if (getSetting('lrcmux') !== 'si') return undefined
	const query = new URLSearchParams(
		Object.entries({ isrc: track.isrc, artist: track.artist, title: track.title, album: track.album, duration: track.duration ? String(track.duration) : undefined, level: 'word', strict: 'true', format: 'json' }).filter(([, v]) => v) as [string, string][]
	)
	const res = await fetch(`https://api.lrcmux.dev/get?${query}`, { headers: { 'User-Agent': 'ruscello' }, signal: AbortSignal.timeout(param('wordLyricsTimeoutMs')) })
	if (res.status === 404) return undefined
	if (!res.ok) throw new Error(`lrcmux ${res.status}`)
	const hit = (await res.json()) as LrcmuxHit
	if (hit.meta?.level !== 'word' || !Array.isArray(hit.lines) || !hit.lines.length) return undefined
	const lines = hit.lines
		.map((l) =>
			Array.isArray(l.words) && l.words.length
				? wordLine(l.words.map((w) => ({ text: w.text, startMs: w.start, endMs: w.end })))
				: typeof l.text === 'string' && Number.isFinite(l.start) && Number.isFinite(l.end)
					? { text: l.text, startTimeMs: l.start, endTimeMs: l.end }
					: undefined
		)
		.filter((l) => l !== undefined)
	const drift = param('lyricsDriftSeconds')
	if (track.duration) {
		if (Math.abs((hit.track?.duration ?? 0) - track.duration) > drift) return undefined
		if ((lines.at(-1)?.endTimeMs ?? 0) > (track.duration + drift) * 1000) return undefined
	}
	return lines.some((l) => l.words) && agrees(lines, cues) ? made(lines) : undefined
}

/* ---------- Deezer ---------- */

async function fromDeezer(deezerId: string): Promise<Lrc | undefined> {
	const track = await fetchTrack(deezerId)
	const lines = track?.lyrics?.lines ?? []
	return lines.length ? made(lines) : undefined
}

type Track = { deezerId: string; title: string; artist: string; album?: string; duration?: number; isrc?: string }

/** Il testo migliore che si trova: parola per parola (Deezer premium, poi
 *  lrcmux), altrimenti sincronizzato se esiste da qualche parte, altrimenti
 *  piatto, altrimenti niente. */
/** One word lookup per track at a time: many clients asking together, or asking
 *  again while it runs, share it instead of hitting the premium account again. */
const looking = new Map<string, Promise<Lrc | undefined>>()

function wordsFor(track: Track): Promise<Lrc | undefined> {
	let p = looking.get(track.deezerId)
	if (!p) {
		p = fromDeezerWords(track.deezerId)
			.catch(() => ({ lrc: undefined, cues: [] }))
			.then(async (w) => w.lrc ?? (await fromLrcmux(track, w.cues).catch(() => undefined)))
			.finally(() => looking.delete(track.deezerId))
		looking.set(track.deezerId, p)
	}
	return p
}

function remember(deezerId: string, lrc: Lrc) {
	memo.set(deezerId, { at: Date.now(), lrc })
	if (memo.size > param('lyricsMemoMax')) memo.delete(memo.keys().next().value!)
}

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
	// the word sources run alongside Deezer's lines; lrcmux takes ~9 s on a song it has
	// not seen yet, so the answer waits only wordLyricsWaitMs and the words, when they
	// come, replace the remembered lines (yG Music asks again)
	const wordsLater = wordsFor(track)
	const deezer = await fromDeezer(track.deezerId).catch(miss)
	let late = false
	const words = await Promise.race([wordsLater, sleep(param('wordLyricsWaitMs')).then(() => void (late = true))])
	if (late) void wordsLater.then((w) => w && remember(track.deezerId, w))
	// LRCLIB si interroga solo se Deezer non ha i tempi: quasi sempre li ha, e
	// sono quelli dell'incisione che stiamo per suonare
	const lrc = words ?? (deezer?.synced ? deezer : ((await fromLrclib(track).catch(miss)) ?? deezer ?? EMPTY))
	if (!failed || lrc.synced) remember(track.deezerId, lrc)
	return lrc
}
