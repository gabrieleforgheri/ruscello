import type { LyricLine, Lyrics } from './subsonic.ts'

/* I testi sincronizzati: la riga accesa e' l'ultima il cui inizio e' passato
 * (LyricsSyncTests.swift). I testi semplici non hanno tempi e non si accende niente. */

export const isSynced = (l?: Lyrics) => !!l?.synced && !!l.line?.some((x) => x.start !== undefined)

export function activeLine(lines: LyricLine[], seconds: number): number {
	const ms = seconds * 1000
	let found = -1
	for (let i = 0; i < lines.length; i++) if ((lines[i]!.start ?? 0) <= ms) found = i
	return found
}
