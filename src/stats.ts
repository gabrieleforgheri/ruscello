import { getDb, listUsers, param } from './db.ts'
import { cached, type CAlbum, type CArtist, type CTrack } from './catalog.ts'
import { artistPhoto } from './spotify.ts'

/** Le statistiche alla Maloja, per un utente (`userId`) o per tutto il server
 *  (`undefined`): l'admin le mostra adesso, il portale un giorno solo le sue.
 *
 *  Gli ascolti ricostruiti dai totali (source = 'plays') hanno tutti la data
 *  dell'ultimo ascolto di quel brano, che per gli altri e' falsa: contano nei
 *  totali di "sempre" ma non in nessuna vista legata al tempo, se no un brano
 *  sentito 40 volte in un anno farebbe 40 ascolti nel giorno dell'ultimo. */

// ponytail: si carica tutto lo storico in memoria e si calcola in JS; va bene
// fino a qualche centinaio di migliaia di ascolti, oltre servono query SQL.
// It stays in memory between one call and the next (load): read again every time it stopped the
// server, and the music, for 0.4 s (15/12/2026).

export const TZ = 'Europe/Rome'
export type Step = 'hour' | 'day' | 'week' | 'month'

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
	// the same answer for the whole hour: Rome is a whole number of hours from UTC
	const key = Math.floor(ms / 3_600_000)
	let l = hours.get(key)
	if (!l) {
		const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]))
		hours.set(key, (l = { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: WEEKDAYS.indexOf(p.weekday!) }))
	}
	return l
}
const hours = new Map<number, Readonly<{ day: string; hour: number; weekday: number }>>()

const addDays = (day: string, n: number) => {
	const d = new Date(`${day}T00:00:00Z`)
	d.setUTCDate(d.getUTCDate() + n)
	return d.toISOString().slice(0, 10)
}
/** Il lunedi' della settimana di `day`. */
export const weekOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
export const bucket = (day: string, step: Exclude<Step, 'hour'>) =>
	step === 'day' ? day : step === 'week' ? weekOf(day) : day.slice(0, 7)

/** The songs listened to, kept until their row changes (`updated`). */
const tracks = new Map<string, { updated: number | null; track: Track }>()

function trackInfo(id: string, updated: number | null): Track {
	const hit = tracks.get(id)
	if (hit && hit.updated === updated) return hit.track
	const c = cached<CTrack>(id, true)
	const track: Track = c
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
	tracks.set(id, { updated, track })
	return track
}

let everyone: readonly Listen[] = []
let stamp = ''

/** Tutti gli ascolti, in ordine di tempo. Listens are only added, or deleted with their user: the
 *  same count, last id and dates (an id can come back after a deletion) are the same list. A song's new data shows from the next listen on. */
export function load(userId?: number): readonly Listen[] {
	const s = getDb().prepare('SELECT COUNT(*) AS n, MAX(id) AS last, TOTAL(at) AS dates FROM listens').get() as { n: number; last: number | null; dates: number }
	const now = `${s.n} ${s.last} ${s.dates}`
	if (stamp !== now) {
		const rows = getDb()
			.prepare(
				`SELECT l.at, l.user_id AS userId, l.entity_id AS id, l.client, l.quality, l.source, e.updated_at AS updated
				 FROM listens l LEFT JOIN entities e ON e.id = l.entity_id ORDER BY l.at, l.id`
			)
			.all() as (Omit<Listen, 'dated' | 'day' | 'hour' | 'weekday' | 'track'> & { updated: number | null })[]
		everyone = rows.map(({ updated, ...r }) => ({ ...r, dated: r.source !== 'plays', ...local(r.at), track: trackInfo(r.id, updated) }))
		stamp = now
	}
	return userId === undefined ? everyone : everyone.filter((l) => l.userId === userId)
}

/** Un periodo: `today`, `7d`, `30d`, `365d` (gli ultimi N giorni fino ad
 *  adesso), `all`, oppure `AAAA-MM-GG..AAAA-MM-GG`, estremi compresi, giorni
 *  di Roma. `step` e' la grana del grafico: per ora se il periodo e' corto. */
export type Period = { range: string; since?: number; from?: string; to: string; step: Step }
const ROLLING: Record<string, [number, Step]> = { '7d': [7, 'day'], '30d': [30, 'day'], '365d': [365, 'week'] }
const CUSTOM = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/
const realDay = (d: string) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && addDays(d, 0) === d

export function period(range: string, now = Date.now()): Period | undefined {
	const today = local(now).day
	if (range === 'all') return { range, to: today, step: 'month' }
	if (range === 'today') return { range, from: today, to: today, step: 'hour' }
	const rolling = ROLLING[range]
	if (rolling) return { range, since: now - rolling[0] * 86_400_000, from: addDays(today, -rolling[0] + 1), to: today, step: rolling[1] }
	const m = CUSTOM.exec(range)
	if (!m || !realDay(m[1]!) || !realDay(m[2]!)) return undefined
	const [from, to] = [m[1]!, m[2]!].sort() as [string, string]
	const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
	return { range: `${from}..${to}`, from, to, step: days <= 2 ? 'hour' : days <= 92 ? 'day' : days <= 731 ? 'week' : 'month' }
}

/** Gli ascolti che valgono per un periodo: per "sempre" tutti, per gli altri
 *  solo quelli con una data vera. */
export function within(all: readonly Listen[], range: string | Period, now = Date.now()): readonly Listen[] {
	const p = typeof range === 'string' ? period(range, now) : range
	if (!p || p.range === 'all') return all
	return all.filter((l) => l.dated && (p.since !== undefined ? l.at >= p.since : l.day >= p.from! && l.day <= p.to))
}

const minutes = (ls: readonly Listen[]) => Math.round(ls.reduce((s, l) => s + l.track.duration, 0) / 60)

export function overview(ls: readonly Listen[]) {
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
const artistCover = (id: string) => {
	const a = cached<CArtist>(id, true)
	return a && artistPhoto(a)
}

function keys(l: Listen, kind: Kind): Omit<Entry, 'listens' | 'minutes' | 'users'>[] {
	const t = l.track
	if (kind === 'track') return [{ id: t.id, name: t.title, sub: t.artist, subId: t.artists[0]?.id, cover: t.cover }]
	if (kind === 'album') return t.albumId ? [{ id: t.albumId, name: t.album, sub: t.artist, subId: t.artists[0]?.id, cover: t.cover }] : []
	return t.artists.map((a) => ({ id: a.id, name: a.name }))
}

export function top(ls: readonly Listen[], kind: Kind, limit = 20) {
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
			cover: (kind === 'artist' ? artistCover(e.id) : undefined) ?? e.cover
		}))
}

/** Ascolti e minuti per giorno/settimana/mese, buchi compresi. */
export function pulse(ls: readonly Listen[], step: Step, fromDay?: string, toDay = local(Date.now()).day) {
	const dated = ls.filter((l) => l.dated)
	const start = fromDay ?? dated[0]?.day
	if (!start) return []
	// per ora: "AAAA-MM-GG HH"
	const key = (day: string, hour: number) => (step === 'hour' ? `${day} ${String(hour).padStart(2, '0')}` : bucket(day, step))
	const out = new Map<string, { bucket: string; listens: number; minutes: number }>()
	for (let d = start; d <= toDay; d = addDays(d, 1))
		for (let h = 0; h < (step === 'hour' ? 24 : 1); h++) {
			const b = key(d, h)
			if (!out.has(b)) out.set(b, { bucket: b, listens: 0, minutes: 0 })
		}
	for (const l of dated) {
		const e = out.get(key(l.day, l.hour))
		if (!e) continue
		e.listens++
		e.minutes += l.track.duration / 60
	}
	return [...out.values()].map((e) => ({ ...e, minutes: Math.round(e.minutes) }))
}

/** Il calendario a quadretti: ultime 53 settimane, da lunedi'. */
export function calendar(ls: readonly Listen[], today = local(Date.now()).day) {
	const start = weekOf(addDays(today, -364))
	const counts = new Map<string, number>()
	for (const l of ls) if (l.dated && l.day >= start) counts.set(l.day, (counts.get(l.day) ?? 0) + 1)
	const days: { day: string; listens: number }[] = []
	for (let d = start; d <= today; d = addDays(d, 1)) days.push({ day: d, listens: counts.get(d) ?? 0 })
	return days
}

/** Il n.1 di ogni settimana o mese: brano e artista piu' ascoltati. */
export function numberOnes(ls: readonly Listen[], step: 'week' | 'month') {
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
export function weeksAtOne(ls: readonly Listen[]) {
	const out = new Map<string, number>()
	for (const w of numberOnes(ls, 'week')) if (w.artist) out.set(w.artist.id, (out.get(w.artist.id) ?? 0) + 1)
	return out
}

export function clock(ls: readonly Listen[]) {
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
export function milestones(ls: readonly Listen[]) {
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
export function recent(ls: readonly Listen[], limit = 50) {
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

export function devices(ls: readonly Listen[]) {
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
function people(all: readonly Listen[], scoped: readonly Listen[], userId?: number) {
	const names = usernames()
	const byUser = new Map<number, Listen[]>()
	for (const l of all) {
		const g = byUser.get(l.userId)
		if (g) g.push(l)
		else byUser.set(l.userId, [l])
	}
	const artistsOf = (ls: readonly Listen[]) => new Map(top(ls, 'artist', param('statsAffinityArtists')).map((a) => [a.id, a.name]))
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

/** Tutto quello che serve alla pagina di un utente o del server. */
export function report(userId: number | undefined, p: Period, now = Date.now()) {
	const everyone = load()
	const all = userId === undefined ? everyone : everyone.filter((l) => l.userId === userId)
	const ls = within(all, p, now)
	const n = param('statsTop')
	return {
		range: p.range,
		overview: overview(ls),
		lifetime: overview(all),
		top: { tracks: top(ls, 'track', n), artists: top(ls, 'artist', n), albums: top(ls, 'album', n) },
		pulse: { step: p.step, data: pulse(ls, p.step, p.from, p.to) },
		calendar: calendar(all, local(now).day),
		numberOnes: {
			weeks: numberOnes(all, 'week').slice(0, param('statsNumberOneWeeks')),
			months: numberOnes(all, 'month').slice(0, param('statsNumberOneMonths'))
		},
		clock: clock(ls),
		milestones: milestones(all).slice(0, param('statsMilestones')),
		devices: devices(ls),
		recent: recent(all, param('statsRecent')),
		people: people(everyone, all, userId),
		affinityArtists: param('statsAffinityArtists')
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
export function entity(kind: 'artist' | 'album', id: string, p: Period, now = Date.now()) {
	const all = load()
	const has = (l: Listen) => (kind === 'artist' ? l.track.artists.some((a) => a.id === id) : l.track.albumId === id)
	const mine = all.filter(has)
	const ls = within(mine, p, now)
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
		range: p.range,
		overview: overview(ls),
		listeners: [...perUser.entries()]
			.map(([u, n], i) => ({ userId: u, username: names.get(u) ?? `#${u}`, listens: n, weeksAtOne: weeks[i] }))
			.sort((a, b) => b.listens - a.listens),
		weeksAtOne: kind === 'artist' ? (weeksAtOne(all).get(id) ?? 0) : undefined,
		top: { tracks: top(ls, 'track', param('statsTop')), albums: kind === 'artist' ? top(ls, 'album', param('statsEntityAlbums')) : [] },
		pulse: { step: p.step, data: pulse(ls, p.step, p.from, p.to) },
		first: firstDated ? { ...brief(firstDated), username: names.get(firstDated.userId) } : null,
		recent: recent(mine, param('statsEntityRecent')).map((r) => ({ ...r, username: names.get(r.userId) }))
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
