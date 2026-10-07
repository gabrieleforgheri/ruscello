import type { Song } from './subsonic.ts'

/* La coda, come in Navify (PlayerEngine.swift) e in Spotify:
 *   - "Riproduci dopo" e "Aggiungi alla coda" mettono i brani in una coda
 *     manuale, che sta sempre subito dopo il brano in corso, prima del resto
 *     della sorgente, anche quando lo shuffle rimescola tutto il resto;
 *   - avviare una sorgente nuova (un album, una playlist) svuota la coda manuale;
 *   - lo shuffle si accende e si spegne senza fermare il brano in corso.
 * Ogni voce ha una chiave sua: lo stesso brano puo' comparire due volte.
 * Smart Shuffle: i brani consigliati (suggested) stanno fra quelli della
 * sorgente, uno ogni tre, ma non in `source`: spegnendo lo shuffle spariscono. */

/** `auto`: added by Autoplay when the queue ran out (lib/autoplay.svelte.ts), not part of the source. */
export type Entry = { key: number; song: Song; manual?: boolean; suggested?: boolean; auto?: boolean }
export type Queue = {
	list: Entry[]
	index: number
	/** La sorgente nell'ordine originale, per spegnere lo shuffle. */
	source: Entry[]
	shuffle: boolean
	/** Smart Shuffle (sempre con shuffle acceso). */
	smart?: boolean
}
export type Repeat = 'off' | 'all' | 'one'

let nextKey = 1
export const entry = (song: Song, manual = false): Entry => ({ key: nextKey++, song, ...(manual && { manual: true }) })
/** La stessa voce con una chiave nuova (riapertura, Connect). */
export const renew = (e: Entry): Entry => ({ ...e, key: nextKey++ })
export const empty = (): Queue => ({ list: [], index: 0, source: [], shuffle: false })

/** Fisher-Yates; `random` si cambia nei test. */
export function shuffled<T>(items: T[], random = Math.random): T[] {
	const out = items.slice()
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[out[i], out[j]] = [out[j]!, out[i]!]
	}
	return out
}

export const current = (q: Queue) => q.list[q.index]
export const upcoming = (q: Queue) => q.list.slice(q.index + 1)
const pendingManual = (q: Queue) => upcoming(q).filter((e) => e.manual)

/** Una sorgente nuova, partendo da `start`. Con lo shuffle il brano scelto
 *  resta primo e il resto si mescola dietro. */
export function start(songs: Song[], startAt: number, shuffle: boolean, random = Math.random): Queue {
	const source = songs.map((s) => entry(s))
	const i = Math.min(Math.max(startAt, 0), source.length - 1)
	if (!shuffle) return { list: source, index: i, source, shuffle }
	const rest = source.filter((_, j) => j !== i)
	return { list: [source[i]!, ...shuffled(rest, random)], index: 0, source, shuffle }
}

/** Il bottone shuffle delle intestazioni: tutto mescolato, dal primo. */
export function startShuffled(songs: Song[], random = Math.random): Queue {
	const source = songs.map((s) => entry(s))
	return { list: shuffled(source, random), index: 0, source, shuffle: true }
}

export function setShuffle(q: Queue, on: boolean, random = Math.random): Queue {
	if (on === q.shuffle || !q.list.length) return { ...q, shuffle: on }
	const cur = current(q)!
	const manual = pendingManual(q)
	// per chiave: nel $state del player list e source danno proxy diversi della stessa voce
	if (on) {
		const rest = q.source.filter((e) => e.key !== cur.key)
		return { ...q, shuffle: true, list: [cur, ...manual, ...shuffled(rest, random)], index: 0 }
	}
	const at = q.source.findIndex((e) => e.key === cur.key)
	if (at < 0) return { ...q, shuffle: false, list: [cur, ...manual, ...q.source], index: 0 }
	return { ...q, shuffle: false, list: [...q.source.slice(0, at + 1), ...manual, ...q.source.slice(at + 1)], index: at }
}

/** Smart Shuffle: i consigli fra le voci della sorgente ancora da suonare,
 *  uno ogni `every`. Quelli di prima si tolgono; brano in corso e coda
 *  manuale non si toccano. */
export function sprinkle(q: Queue, songs: Song[], every = 3): Queue {
	const head = q.list.slice(0, q.index + 1)
	const manual = pendingManual(q)
	const rest = upcoming(q).filter((e) => !e.manual && !e.suggested)
	const playing = current(q)?.song.id
	const extra = songs.filter((s) => s.id !== playing).map((s): Entry => ({ ...entry(s), suggested: true }))
	const mixed = rest.flatMap((e, i) => ((i + 1) % every === 0 && extra.length ? [e, extra.shift()!] : [e]))
	return { ...q, list: [...head, ...manual, ...mixed] }
}

/** Il "+" su un consiglio: diventa un brano della sorgente come gli altri. */
export function keep(q: Queue, key: number): Queue {
	const e = q.list.find((x) => x.key === key)
	if (!e?.suggested) return q
	const kept = { ...e, suggested: undefined }
	return { ...q, list: q.list.map((x) => (x === e ? kept : x)), source: [...q.source, kept] }
}

/** "Riproduci dopo": in testa alla coda manuale. "Aggiungi alla coda": in
 *  fondo alla coda manuale, sempre prima della sorgente. */
export function enqueue(q: Queue, songs: Song[], where: 'next' | 'last'): Queue {
	const added = songs.map((s) => entry(s, true))
	if (!q.list.length) return { list: added, index: 0, source: [], shuffle: q.shuffle }
	const manual = pendingManual(q)
	const rest = upcoming(q).filter((e) => !e.manual)
	const head = q.list.slice(0, q.index + 1)
	return { ...q, list: [...head, ...(where === 'next' ? [...added, ...manual] : [...manual, ...added]), ...rest] }
}

/** Toglie una voce che deve ancora suonare. */
export function remove(q: Queue, key: number): Queue {
	const i = q.list.findIndex((e) => e.key === key)
	if (i <= q.index) return q
	return { ...q, list: q.list.filter((e) => e.key !== key), source: q.source.filter((e) => e.key !== key) }
}

/** Sposta una voce fra quelle in arrivo (indici relativi a upcoming). Una
 *  voce portata fra i manuali diventa manuale, e viceversa, come nella coda
 *  di Spotify dove la sezione decide cos'e'. */
export function move(q: Queue, from: number, to: number): Queue {
	const next = upcoming(q)
	const [moved] = next.splice(from, 1)
	if (!moved) return q
	// sul confine fra le due sezioni la voce resta quello che era
	const manualLeft = next.filter((e) => e.manual).length
	next.splice(to, 0, { ...moved, manual: to < manualLeft || (to === manualLeft && !!moved.manual) || undefined })
	return { ...q, list: [...q.list.slice(0, q.index + 1), ...next] }
}

/** Autoplay, like Spotify: similar songs after everything else, outside the source (a new
 *  source or the shuffle drop them); the same song twice is skipped. */
export function autoplay(q: Queue, songs: Song[]): Queue {
	const have = new Set(q.list.map((e) => e.song.id))
	const added = songs.filter((s) => !have.has(s.id) && (have.add(s.id), true)).map((s): Entry => ({ ...entry(s), auto: true }))
	return added.length ? { ...q, list: [...q.list, ...added] } : q
}

export function clearUpcoming(q: Queue): Queue {
	return { ...q, list: q.list.slice(0, q.index + 1) }
}

/** L'indice dopo un passo, o undefined a fine coda senza ripetizione. */
export function step(q: Queue, delta: 1 | -1, repeat: Repeat): number | undefined {
	const target = q.index + delta
	if (target >= 0 && target < q.list.length) return target
	if (repeat === 'off') return delta < 0 ? 0 : undefined
	return delta < 0 ? q.list.length - 1 : 0
}
