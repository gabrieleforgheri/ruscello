import * as catalog from './catalog.ts'
import { getDb, param } from './db.ts'
import * as library from './library.ts'
import { DAYLIST, blend, daily, seeded, shuffle, unheard, vote, type MixCard } from './mixes.ts'
import { artistGenres, spotifyArtistId } from './spotify.ts'
import { local } from './stats.ts'

/* daylist, like Spotify's (owner 12/12/2026): one playlist that changes several times a day, at
 * six times of day whose start hours are settings. Inside: the songs the user plays at this time
 * of day (the same weekday counts double), the rest new similar ones (`daylistFreshPercent`).
 * Its title is built by the app from words chosen here, Spotify's way ("indie pop rap italiano
 * carico lunedì pomeriggio"): the Spotify genres of those songs' artists, and a measured mood:
 * Deezer's tempo and loudness of the songs ("carico" / "tranquillo") and their decade when most
 * of them come from an older one. Nothing is guessed: a word without data is left out. */

export const PARTS = ['earlyMorning', 'morning', 'afternoon', 'evening', 'night', 'lateNight'] as const
export type Part = (typeof PARTS)[number]
const START: Record<Part, string> = { earlyMorning: 'daylistEarlyMorning', morning: 'daylistMorning', afternoon: 'daylistAfternoon', evening: 'daylistEvening', night: 'daylistNight', lateNight: 'daylistLateNight' }

/** The time of day at `hour`, and its hours (wrapping past midnight). */
export function partAt(hour: number, starts: Record<Part, number> = startHours()): { part: Part; hours: Set<number> } {
	const sorted = PARTS.map((p) => ({ p, h: starts[p] })).sort((a, b) => a.h - b.h)
	const i = sorted.findLastIndex((x) => x.h <= hour)
	const at = i >= 0 ? i : sorted.length - 1
	const from = sorted[at]!.h
	const to = sorted[(at + 1) % sorted.length]!.h
	const hours = new Set<number>()
	for (let h = from; h !== to || !hours.size; h = (h + 1) % 24) hours.add(h)
	return { part: sorted[at]!.p, hours }
}
const startHours = () => Object.fromEntries(PARTS.map((p) => [p, param(START[p])])) as Record<Part, number>

/** The weekday a time of day belongs to: the small hours are still the night before (Spotify's
 *  "friday late night" at 2 on Saturday). Monday = 0. */
export function weekdayOf(now: number): number {
	const { hour } = local(now)
	return local(hour < param('daylistEarlyMorning') ? now - (hour + 1) * 3_600_000 : now).weekday
}

export type Mood = 'upbeat' | 'chill'
/** The mood of songs from Deezer's tempo (0 = unknown) and loudness, averaged; undefined in between. */
export function moodOf(tracks: { bpm?: number; gain?: number }[]): Mood | undefined {
	const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined)
	const bpm = avg(tracks.map((t) => t.bpm ?? 0).filter((b) => b > 0))
	const gain = avg(tracks.map((t) => t.gain).filter((g): g is number => g !== undefined))
	if (bpm === undefined || gain === undefined) return undefined
	if (bpm >= param('daylistUpbeatBpm') && gain >= param('daylistLoudGain')) return 'upbeat'
	if (bpm <= param('daylistCalmBpm') || gain <= param('daylistQuietGain')) return 'chill'
	return undefined
}

/** The decade most songs come from, when it is an old one (a "90s" daylist), else undefined. */
export function decadeOf(years: number[], now: number): number | undefined {
	const known = years.filter((y) => y > 1900)
	if (!known.length) return undefined
	const count = new Map<number, number>()
	for (const y of known) count.set(Math.floor(y / 10) * 10, (count.get(Math.floor(y / 10) * 10) ?? 0) + 1)
	const [decade, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0]!
	const old = decade + 10 <= new Date(now).getUTCFullYear() - 5
	return old && (n / known.length) * 100 >= param('daylistDecadePercent') ? decade : undefined
}

/** The songs played at this time of day, weighted: one per listen, two on the same weekday. */
function played(userId: number, now: number, hours: Set<number> | undefined, weekday: number): Map<string, number> {
	const rows = getDb()
		.prepare(`SELECT entity_id AS id, at FROM listens WHERE user_id = ? AND at >= ? AND entity_id LIKE 'tr-%'`)
		.all(userId, now - param('daylistDays') * 86_400_000) as { id: string; at: number }[]
	const out = new Map<string, number>()
	for (const r of rows) {
		const l = local(r.at)
		if (hours && !hours.has(l.hour)) continue
		out.set(r.id, (out.get(r.id) ?? 0) + (weekdayOf(r.at) === weekday ? 2 : 1))
	}
	for (const id of library.tasteExcluded(userId)) out.delete(id)
	return out
}

export type Daylist = MixCard & { daylist: { part: Part; weekday: number; genres: string[]; mood?: Mood; decade?: number }; known: string[] }

async function build(userId: number, now: number): Promise<Daylist | undefined> {
	const { part, hours } = partAt(local(now).hour)
	const weekday = weekdayOf(now)
	let weight = played(userId, now, hours, weekday)
	// little heard at this time of day yet: what one plays at any time
	if (weight.size < param('daylistMinListens')) weight = played(userId, now, undefined, weekday)
	if (weight.size < param('daylistMinListens')) return undefined
	const known = [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)!)
	const tracks = library.load<catalog.CTrack>(known.slice(0, 200)).filter((t) => t.artistId).sort((a, b) => weight.get(b.id)! - weight.get(a.id)!)
	if (!tracks.length) return undefined

	// the words: Spotify's genres of the main artists, tempo and loudness, decade
	const byArtist = new Map<string, { name: string; w: number }>()
	for (const t of tracks) {
		const a = byArtist.get(t.artistId) ?? byArtist.set(t.artistId, { name: t.artist, w: 0 }).get(t.artistId)!
		a.w += weight.get(t.id) ?? 0
	}
	const artists = [...byArtist.entries()].sort((a, b) => b[1].w - a[1].w)
	const spotifyOf = new Map<string, string>()
	for (const [id, a] of artists.slice(0, param('daylistGenreArtists'))) {
		const sid = await spotifyArtistId(id.replace(/^ar-/, ''), a.name).catch(() => null)
		if (sid) spotifyOf.set(id, sid)
	}
	const genresOf = await artistGenres([...spotifyOf.values()]).catch(() => new Map<string, string[]>())
	const genreWeight = new Map<string, number>()
	for (const [id, a] of artists) for (const g of genresOf.get(spotifyOf.get(id) ?? '') ?? []) genreWeight.set(g, (genreWeight.get(g) ?? 0) + a.w)
	const genres = [...genreWeight.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => g)
	const top = tracks.slice(0, param('daylistMoodSongs'))
	const full = (await Promise.all(top.map((t) => catalog.getTrackFull(t.id).catch(() => t)))).filter((t): t is catalog.CTrack => !!t)
	const mood = moodOf(full)
	const decade = decadeOf(top.map((t) => t.year ?? 0), now)

	return {
		id: DAYLIST,
		kind: 'daylist',
		name: '',
		artists: artists.slice(0, 3).map(([, a]) => a.name),
		// the app draws the daylist's cover for the time of day (lib/mixes.ts); other clients see the artist
		coverArt: artists[0]![0],
		daylist: { part, weekday, genres, mood, decade },
		known: tracks.map((t) => t.id)
	}
}

/** The daylist of now, made once per time of day (and per day). */
const current = (userId: number, now: number) => daily(`daylist:${userId}:${partAt(local(now).hour).part}`, now, () => build(userId, now))

/** The card for the Home, if it is ready within a moment (the genres can take a while the first
 *  time: it shows at the next visit then). */
export async function daylistCard(userId: number, now = Date.now()): Promise<Omit<Daylist, 'known'> | undefined> {
	const d = await Promise.race([current(userId, now).catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), param('daylistWaitMs')).unref?.())])
	if (!d) return undefined
	const { known: _, ...card } = d
	return card
}

/** The daylist with its songs: the most played at this time always in, the rest by lot, then the
 *  new ones spread through them like the other mixes. */
export async function daylist(userId: number, now = Date.now()) {
	const d = await current(userId, now)
	if (!d) return undefined
	const songs = await daily(`daylist-songs:${userId}:${d.daylist.part}`, now, async () => {
		const random = seeded(`${d.daylist.part}:${d.daylist.weekday}:${userId}:${new Date(now).toISOString().slice(0, 10)}`)
		const size = param('daylistSize')
		const want = Math.min(d.known.length, Math.round((size * (100 - param('daylistFreshPercent'))) / 100))
		const always = d.known.slice(0, Math.ceil(want / 2))
		const picked = [...always, ...shuffle(d.known.slice(always.length), random).slice(0, want - always.length)]
		const seeds = picked.slice(0, param('mixFreshSeeds'))
		const similar = vote(await Promise.all(seeds.map((id) => catalog.trackMix(id).catch(() => []))), [])
		const fresh = unheard(userId, now, similar).slice(0, size - picked.length)
		return blend(shuffle(library.load<catalog.CTrack>(picked), random), fresh)
	})
	const out = library.snoozed(userId, now)
	const { known: _, ...card } = d
	return { ...card, songs: songs.filter((t) => !out.has(t.id)) }
}
