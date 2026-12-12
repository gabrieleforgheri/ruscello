import type { Cue, LyricLine, Lyrics } from './subsonic.ts'

/* I testi sincronizzati: la riga accesa e' l'ultima il cui inizio e' passato
 * (LyricsSyncTests.swift). I testi semplici non hanno tempi e non si accende niente. */

export const isSynced = (l?: Lyrics) => !!l?.synced && !!l.line?.some((x) => x.start !== undefined)

export function activeLine(lines: LyricLine[], seconds: number): number {
	const ms = seconds * 1000
	let found = -1
	for (let i = 0; i < lines.length; i++) if ((lines[i]!.start ?? 0) <= ms) found = i
	return found
}

/** A piece of a word-timed line: a word (or syllable) with when it is sung, or
 *  the gap between two (a space, or nothing between syllables). */
export type Piece = { text: string; start?: number; end?: number }

/** The line cut at its cues' UTF-8 byte ranges (OpenSubsonic songLyrics v2), so
 *  the gaps stay as the line has them. A cue without an end lasts until the next
 *  one starts, the last until the line ends. */
export function pieces(line: LyricLine, cues: Cue[]): Piece[] {
	const bytes = new TextEncoder().encode(line.value)
	const text = (from: number, to?: number) => new TextDecoder().decode(bytes.subarray(from, to))
	const out: Piece[] = []
	let at = 0
	cues.forEach((c, k) => {
		if (c.byteStart < at || c.byteEnd >= bytes.length) return
		if (c.byteStart > at) out.push({ text: text(at, c.byteStart) })
		out.push({ text: text(c.byteStart, c.byteEnd + 1), start: c.start, end: c.end ?? cues[k + 1]?.start ?? line.end ?? c.start + 500 })
		at = c.byteEnd + 1
	})
	if (at < bytes.length) out.push({ text: text(at) })
	return out
}

/** How much of a word has been sung at ms, from 0 to 1. */
export function fill(p: Piece, ms: number): number {
	if (p.start === undefined || p.end === undefined || ms <= p.start) return 0
	return p.end <= p.start ? 1 : Math.min(1, (ms - p.start) / (p.end - p.start))
}
