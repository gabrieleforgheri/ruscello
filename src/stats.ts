import { getDb, listUsers } from './db.ts'
import { cached, type CAlbum, type CArtist, type CTrack } from './catalog.ts'

/** Le statistiche alla Maloja, per un utente (`userId`) o per tutto il server
 *  (`undefined`): l'admin le mostra adesso, il portale un giorno solo le sue.
 *
 *  Gli ascolti ricostruiti dai totali (source = 'plays') hanno tutti la data
 *  dell'ultimo ascolto di quel brano, che per gli altri e' falsa: contano nei
 *  totali di "sempre" ma non in nessuna vista legata al tempo, se no un brano
 *  sentito 40 volte in un anno farebbe 40 ascolti nel giorno dell'ultimo. */

// ponytail: si carica tutto lo storico in memoria e si calcola in JS; va bene
// fino a qualche centinaio di migliaia di ascolti, oltre servono query SQL.

export const TZ = 'Europe/Rome'
export const RANGES = { '7d': 7, '30d': 30, '365d': 365, all: 0 } as const
export type Range = keyof typeof RANGES
export type Step = 'day' | 'week' | 'month'

type Ref = { id: string; name: string }
type Track = {
	id: string
	title: string
	artist: string
	artists: Ref[]
	albumId: string
	album: string
	cover?: string
	duration: number
}
export type Listen = {
	at: number
	userId: number
	id: string
	client: string | null
	quality: string | null
	source: string
	dated: boolean
	day: string
	hour: number
	weekday: number
	track: Track
}

const fmt = new Intl.DateTimeFormat('en-CA', {
	timeZone: TZ,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	hourCycle: 'h23',
	weekday: 'short'
})
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Giorno, ora e giorno della settimana (lunedi' = 0) nel fuso di Roma. */
export function local(ms: number) {
	const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]))
	return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: WEEKDAYS.indexOf(p.weekday!) }
}

const addDays = (day: string, n: number) => {
	const d = new Date(`${day}T00:00:00Z`)
	d.setUTCDate(d.getUTCDate() + n)
	return d.toISOString().slice(0, 10)
}
/** Il lunedi' della settimana di `day`. */
export const weekOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
export const bucket = (day: string, step: Step) =>
	step === 'day' ? day : step === 'week' ? weekOf(day) : day.slice(0, 7)

function trackInfo(id: string, memo: Map<string, Track>): Track {
	let t = memo.get(id)
	if (t) return t
	const c = cached<CTrack>(id, true)
	t = c
		? {
				id,
				title: c.title,
				artist: c.artist,
				artists: c.artists?.length ? c.artists : [{ id: c.artistId, name: c.artist }],
				albumId: c.albumId,
				album: c.album,
				cover: c.cover ?? cached<CAlbum>(c.albumId, true)?.cover,
				duration: c.duration || 0
			}
		: { id, title: id, artist: '?', artists: [], albumId: '', album: '', duration: 0 }
	memo.set(id, t)
	return t
}

/** Tutti gli ascolti, in ordine di tempo. */
export function load(userId?: number): Listen[] {
	const rows = getDb()
		.prepare(
			`SELECT at, user_id AS userId, entity_id AS id, client, quality, source FROM listens
			 WHERE (:uid IS NULL OR user_id = :uid) ORDER BY at, id`
		)
		.all({ uid: userId ?? null }) as Omit<Listen, 'dated' | 'day' | 'hour' | 'weekday' | 'track'>[]
	const memo = new Map<string, Track>()
	return rows.map((r) => ({ ...r, dated: r.source !== 'plays', ...local(r.at), track: trackInfo(r.id, memo) }))
}

/** Gli ascolti che valgono per un periodo: per "sempre" tutti, per gli altri
 *  solo quelli con una data vera. */
export function within(all: Listen[], range: Range, now = Date.now()): Listen[] {
	const days = RANGES[range]
	if (!days) return all
	const from = now - days * 86_400_000
	return all.filter((l) => l.dated && l.at >= from)
}

const minutes = (ls: Listen[]) => Math.round(ls.reduce((s, l) => s + l.track.duration, 0) / 60)

export function overview(ls: Listen[]) {
	const dated = ls.filter((l) => l.dated)
	return {
		listens: ls.length,
		undated: ls.length - dated.length,
		minutes: minutes(ls),
		tracks: new Set(ls.map((l) => l.id)).size,
		artists: new Set(ls.flatMap((l) => l.track.artists.map((a) => a.id))).size,
		albums: new Set(ls.map((l) => l.track.albumId).filter(Boolean)).size,
		first: dated[0]?.at ?? null,
		last: ls.at(-1)?.at ?? null
	}
}

export type Kind = 'track' | 'artist' | 'album'
type Entry = { id: string; name: string; sub?: string; subId?: string; cover?: string; listens: number; minutes: number; users: Set<number> }

/** Le chiavi di un ascolto per una classifica: un featuring conta per tutti
 *  gli artisti del brano, come in Maloja. */
function keys(l: Listen, kind: Kind): Omit<Entry, 'listens' | 'minutes' | 'users'>[] {
	const t = l.track
	if (kind === 'track') return [{ id: t.id, name: t.title, sub: t.artist, subId: t.artists[0]?.id, cover: t.cover }]
	if (kind === 'album') return t.albumId ? [{ id: t.albumId, name: t.album, sub: t.artist, subId: t.artists[0]?.id, cover: t.cover }] : []
	return t.artists.map((a) => ({ id: a.id, name: a.name }))
}

export function top(ls: Listen[], kind: Kind, limit = 20) {
	const map = new Map<string, Entry>()
	for (const l of ls)
		for (const k of keys(l, kind)) {
			let e = map.get(k.id)
			if (!e) map.set(k.id, (e = { ...k, listens: 0, minutes: 0, users: new Set() }))
			e.listens++
			e.minutes += l.track.duration / 60
			e.users.add(l.userId)
		}
	return [...map.values()]
		.sort((a, b) => b.listens - a.listens || b.minutes - a.minutes)
		.slice(0, limit)
		.map((e, i) => ({
			...e,
			rank: i + 1,
			minutes: Math.round(e.minutes),
			users: e.users.size,
			cover: e.cover ?? (kind === 'artist' ? cached<CArtist>(e.id, true)?.cover : undefined)
		}))
}

/** Ascolti e minuti per giorno/settimana/mese, buchi compresi. */
export function pulse(ls: Listen[], step: Step, fromDay?: string, toDay = local(Date.now()).day) {
	const dated = ls.filter((l) => l.dated)
	const start = fromDay ?? dated[0]?.day
	if (!start) return []
	const out = new Map<string, { bucket: string; listens: number; minutes: number }>()
	for (let d = start; d <= toDay; d = addDays(d, 1)) {
		const b = bucket(d, step)
		if (!out.has(b)) out.set(b, { bucket: b, listens: 0, minutes: 0 })
	}
	for (const l of dated) {
		const e = out.get(bucket(l.day, step))
		if (!e) continue
		e.listens++
		e.minutes += l.track.duration / 60
	}
	return [...out.values()].map((e) => ({ ...e, minutes: Math.round(e.minutes) }))
}

/** Il calendario a quadretti: ultime 53 settimane, da lunedi'. */
export function calendar(ls: Listen[], today = local(Date.now()).day) {
	const start = weekOf(addDays(today, -364))
	const counts = new Map<string, number>()
	for (const l of ls) if (l.dated && l.day >= start) counts.set(l.day, (counts.get(l.day) ?? 0) + 1)
	const days: { day: string; listens: number }[] = []
	for (let d = start; d <= today; d = addDays(d, 1)) days.push({ day: d, listens: counts.get(d) ?? 0 })
	return days
}

/** Il n.1 di ogni settimana o mese: brano e artista piu' ascoltati. */
export function numberOnes(ls: Listen[], step: Exclude<Step, 'day'>) {
	const groups = new Map<string, Listen[]>()
	for (const l of ls) {
		if (!l.dated) continue
		const b = bucket(l.day, step)
		const g = groups.get(b)
		if (g) g.push(l)
		else groups.set(b, [l])
	}
	return [...groups.entries()]
		.map(([b, g]) => ({ bucket: b, listens: g.length, track: top(g, 'track', 1)[0], artist: top(g, 'artist', 1)[0] }))
		.sort((a, b) => b.bucket.localeCompare(a.bucket))
}

/** Quante settimane ogni artista e' stato primo. */
export function weeksAtOne(ls: Listen[]) {
	const out = new Map<string, number>()
	for (const w of numberOnes(ls, 'week')) if (w.artist) out.set(w.artist.id, (out.get(w.artist.id) ?? 0) + 1)
	return out
}

export function clock(ls: Listen[]) {
	const hours = Array<number>(24).fill(0)
	const weekdays = Array<number>(7).fill(0)
	for (const l of ls) {
		if (!l.dated) continue
		hours[l.hour]!++
		weekdays[l.weekday]!++
	}
	return { hours, weekdays }
}

const MILESTONES = [1, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000]

/** L'n-esimo ascolto con una data vera, e il primo ascolto dei suoi artisti
 *  preferiti. */
export function milestones(ls: Listen[]) {
	const dated = ls.filter((l) => l.dated)
	const counts = MILESTONES.filter((n) => n <= dated.length).map((n) => ({ kind: 'count' as const, n, ...brief(dated[n - 1]!) }))
	const firsts = top(ls, 'artist', 10).flatMap((a) => {
		const first = dated.find((l) => l.track.artists.some((x) => x.id === a.id))
		return first ? [{ kind: 'first' as const, ...brief(first), artist: a.name, artistId: a.id }] : []
	})
	return [...counts, ...firsts].sort((a, b) => b.at - a.at)
}

const brief = (l: Listen) => ({
	at: l.at,
	userId: l.userId,
	trackId: l.id,
	title: l.track.title,
	artist: l.track.artist,
	artistId: l.track.artists[0]?.id,
	albumId: l.track.albumId,
	cover: l.track.cover,
	client: l.client,
	quality: l.quality,
	source: l.source
})

/** Gli ultimi ascolti. Dei ricostruiti si mostra solo il piu' recente per
 *  brano: e' l'unico con la data giusta. */
export function recent(ls: Listen[], limit = 50) {
	const out: ReturnType<typeof brief>[] = []
	const seen = new Set<string>()
	for (let i = ls.length - 1; i >= 0 && out.length < limit; i--) {
		const l = ls[i]!
		if (!l.dated) {
			const k = `${l.userId}|${l.id}`
			if (seen.has(k)) continue
			seen.add(k)
		}
		out.push(brief(l))
	}
	return out.sort((a, b) => b.at - a.at)
}

export function devices(ls: Listen[]) {
	const count = (f: (l: Listen) => string | null) => {
		const m = new Map<string, number>()
		for (const l of ls) if (l.dated) m.set(f(l) ?? 'sconosciuto', (m.get(f(l) ?? 'sconosciuto') ?? 0) + 1)
		return [...m.entries()].map(([name, listens]) => ({ name, listens })).sort((a, b) => b.listens - a.listens)
	}
	return { clients: count((l) => l.client), qualities: count((l) => l.quality), sources: count((l) => l.source) }
}

const usernames = () => new Map(listUsers().map((u) => [u.id, u.username]))

/** Il confronto fra utenti: per il server, i totali di ciascuno; per un
 *  utente, quanto i suoi artisti coincidono con quelli degli altri. */
function people(all: Listen[], scoped: Listen[], userId?: number) {
	const names = usernames()
	const byUser = new Map<number, Listen[]>()
	for (const l of all) {
		const g = byUser.get(l.userId)
		if (g) g.push(l)
		else byUser.set(l.userId, [l])
	}
	const artistsOf = (ls: Listen[]) => new Map(top(ls, 'artist', 50).map((a) => [a.id, a.name]))
	if (userId === undefined)
		return [...byUser.entries()]
			.map(([id, ls]) => ({ userId: id, username: names.get(id) ?? `#${id}`, ...overview(ls), topArtist: top(ls, 'artist', 1)[0]?.name ?? null }))
			.sort((a, b) => b.listens - a.listens)
	const mine = artistsOf(scoped)
	return [...byUser.entries()]
		.filter(([id]) => id !== userId)
		.map(([id, ls]) => {
			const theirs = artistsOf(ls)
			const shared = [...mine.keys()].filter((a) => theirs.has(a))
			const union = new Set([...mine.keys(), ...theirs.keys()]).size
			return {
				userId: id,
				username: names.get(id) ?? `#${id}`,
				affinity: union ? Math.round((shared.length / union) * 100) : 0,
				shared: shared.slice(0, 8).map((a) => ({ id: a, name: mine.get(a)! }))
			}
		})
		.sort((a, b) => b.affinity - a.affinity)
}

const STEP: Record<Range, Step> = { '7d': 'day', '30d': 'day', '365d': 'week', all: 'month' }

/** Tutto quello che serve alla pagina di un utente o del server. */
export function report(userId: number | undefined, range: Range, now = Date.now()) {
	const everyone = load()
	const all = userId === undefined ? everyone : everyone.filter((l) => l.userId === userId)
	const ls = within(all, range, now)
	const days = RANGES[range]
	const today = local(now).day
	return {
		range,
		overview: overview(ls),
		lifetime: overview(all),
		top: { tracks: top(ls, 'track', 25), artists: top(ls, 'artist', 25), albums: top(ls, 'album', 25) },
		pulse: { step: STEP[range], data: pulse(ls, STEP[range], days ? addDays(today, -days + 1) : undefined, today) },
		calendar: calendar(all, today),
		numberOnes: { weeks: numberOnes(all, 'week').slice(0, 26), months: numberOnes(all, 'month').slice(0, 24) },
		clock: clock(ls),
		milestones: milestones(all).slice(0, 30),
		devices: devices(ls),
		recent: recent(all, 50),
		people: people(everyone, all, userId)
	}
}

/** Riepilogo per utente, per la pagina principale dell'admin. */
export function summary(now = Date.now()) {
	const names = usernames()
	const all = load()
	const week = within(all, '7d', now)
	return [...names.entries()]
		.map(([id, username]) => {
			const mine = all.filter((l) => l.userId === id)
			const last = recent(mine, 1)[0]
			return {
				userId: id,
				username,
				listens: mine.length,
				week: week.filter((l) => l.userId === id).length,
				minutes: minutes(mine),
				last: last ?? null
			}
		})
		.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0))
}

/** La pagina di un artista o di un album. */
export function entity(kind: 'artist' | 'album', id: string, range: Range, now = Date.now()) {
	const all = load()
	const has = (l: Listen) => (kind === 'artist' ? l.track.artists.some((a) => a.id === id) : l.track.albumId === id)
	const mine = all.filter(has)
	const ls = within(mine, range, now)
	const names = usernames()
	const perUser = new Map<number, number>()
	for (const l of ls) perUser.set(l.userId, (perUser.get(l.userId) ?? 0) + 1)
	const info = cached<CArtist | CAlbum>(id, true)
	const fromListen = mine[0]?.track
	const name = info?.name ?? (kind === 'artist' ? fromListen?.artists.find((a) => a.id === id)?.name : fromListen?.album) ?? id
	const firstDated = mine.find((l) => l.dated)
	const weeks = [...perUser.keys()].map((u) => weeksAtOne(all.filter((l) => l.userId === u)).get(id) ?? 0)
	return {
		kind,
		id,
		name,
		artist: info && 'artist' in info ? info.artist : undefined,
		artistId: info && 'artistId' in info ? info.artistId : undefined,
		cover: info?.cover ?? fromListen?.cover,
		range,
		overview: overview(ls),
		listeners: [...perUser.entries()]
			.map(([u, n], i) => ({ userId: u, username: names.get(u) ?? `#${u}`, listens: n, weeksAtOne: weeks[i] }))
			.sort((a, b) => b.listens - a.listens),
		weeksAtOne: kind === 'artist' ? (weeksAtOne(all).get(id) ?? 0) : undefined,
		top: { tracks: top(ls, 'track', 25), albums: kind === 'artist' ? top(ls, 'album', 12) : [] },
		pulse: pulse(ls, STEP[range], RANGES[range] ? addDays(local(now).day, -RANGES[range] + 1) : undefined),
		first: firstDated ? { ...brief(firstDated), username: names.get(firstDated.userId) } : null,
		recent: recent(mine, 20).map((r) => ({ ...r, username: names.get(r.userId) }))
	}
}

/** Tutti gli ascolti di un utente, per portarseli via. */
export function exportRows(userId: number) {
	return load(userId).map((l) => ({
		time: new Date(l.at).toISOString(),
		dated: l.dated,
		track_id: l.id,
		title: l.track.title,
		artist: l.track.artists.map((a) => a.name).join(', ') || l.track.artist,
		album: l.track.album,
		duration: l.track.duration,
		client: l.client ?? '',
		quality: l.quality ?? '',
		source: l.source
	}))
}

export function toCsv(rows: Record<string, unknown>[]): string {
	if (!rows.length) return ''
	const cols = Object.keys(rows[0]!)
	const cell = (v: unknown) => {
		const s = String(v ?? '')
		return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
	}
	return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n'
}
