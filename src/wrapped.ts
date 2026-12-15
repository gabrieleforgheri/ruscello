import { getDb, getSetting, getUserPref, param, setUserPref } from './db.ts'
import { cached, type CAlbum, type CTrack } from './catalog.ts'
import { artistGenres, spotifyArtistId } from './spotify.ts'
import * as stats from './stats.ts'
import { parseId } from './catalog.ts'
import * as cache from './cache.ts'
import * as download from './download.ts'
import { defaultQuality } from './deezer.ts'
import { requestedQuality } from './quality.ts'

/* Wrapped, like Spotify's (owner 12/12/2026): the year in listening from Jan 1 to
 * `wrappedCutoff`, shown from `wrappedShowFrom` to `wrappedShowUntil`, for users
 * with at least `wrappedMinListens`. Built once per user and year in the background
 * (Spotify's genres take a while the first time) and stored in `user_prefs`
 * `wrapped:<year>`: the period is over, the answer does not change. */

const VERSION = 2

export type Status = 'married' | 'situationship' | 'serial' | 'single' | 'complicated' | 'steady'
export type Place = 'night' | 'commute' | 'desk' | 'kitchen' | 'dawn' | 'couch'
/** A decade and its part: 1950 + 'late' = the late 50s */
export type Era = { decade: number; part: 'early' | 'mid' | 'late' }

export type Wrapped = {
	v: number
	year: number
	minutes: number
	listens: number
	songs: { id: string; title: string; artist: string; cover?: string; plays: number; first: string }[]
	/** the top 100, for "Your Top Songs" */
	playlist: string[]
	artists: { id: string; name: string; cover?: string; minutes: number; plays: number; fan?: { first: true } | { top: number } }[]
	album?: { id: string; name: string; artist: string; cover?: string; minutes: number }
	genres: { count: number; top: { name: string; songs: string[] }[] }
	age?: { age: number; era: Era; last?: { age: number; era: Era } }
	status: { key: Status; figure: number }
	place: Place
}

/** The Wrapped year now, or nothing outside the window: in January it is still last year's. */
export function wrappedYear(now = Date.now()): number | undefined {
	if (getSetting('wrapped') === 'no') return undefined
	const day = stats.local(now).day
	const year = Number(day.slice(0, 4))
	const md = day.slice(5)
	const from = getSetting('wrappedShowFrom') ?? '12-01'
	const until = getSetting('wrappedShowUntil') ?? '01-31'
	if (md >= from) return year
	if (until < from && md <= until) return year - 1
	return undefined
}

const building = new Map<string, Promise<void>>()

/** The stored Wrapped, or 'building' (asked again in a few seconds), or undefined (none this year). */
export function wrappedFor(userId: number, now = Date.now()): Wrapped | 'building' | undefined {
	const year = wrappedYear(now)
	if (year === undefined) return undefined
	const saved = getUserPref(userId, `wrapped:${year}`)
	if (saved) {
		const w = JSON.parse(saved) as Wrapped | { none: true; v: number }
		// `none` is no longer written: the count below answers it, also after a settings change
		if (w.v === VERSION && !('none' in w)) return w
	}
	// counted before saying 'building': the Home showed "getting your Wrapped ready…" to someone with
	// too few listens, and it vanished a few seconds later (15/12/2026)
	if (yearListens(userId, year).length < param('wrappedMinListens')) return undefined
	const key = `${userId}:${year}`
	if (!building.has(key))
		building.set(
			key,
			build(userId, year)
				.then((w) => setUserPref(userId, `wrapped:${year}`, JSON.stringify(w)))
				.catch((e) => console.warn('wrapped:', userId, (e as Error).message))
				.finally(() => building.delete(key))
		)
	return 'building'
}

/** How many people opened their Wrapped this year ("… opened their Wrapped. You're next."). */
export function openedCount(year: number): number {
	return (getDb().prepare('SELECT count(*) AS n FROM user_prefs WHERE key = ?').get(`wrapped-aperto:${year}`) as { n: number }).n
}

/** The songs the stories play, in their order (the app's `SNIPPET`): top 5, the genres', the #1 artist's. */
export function snippetIds(w: Wrapped): string[] {
	const artist = w.artists[0]?.name.toLowerCase()
	const own = artist ? w.songs.find((x) => x.artist.toLowerCase().includes(artist))?.id : undefined
	return [...new Set([...w.songs.slice(0, 5).map((x) => x.id), ...w.genres.top.flatMap((g) => g.songs), ...(own ? [own] : [])])]
}

const warming = new Set<number>()
/** Puts the snippets' songs in the audio cache one after another (owner 12/12: "le canzoni non
 *  caricano abbastanza velocemente… le devi caricare tutte"): a cold song makes the snippet wait
 *  until a third of it has come from Deezer. Same quality the app asks (mp3 128). */
export async function warm(userId: number, w: Wrapped): Promise<void> {
	if (warming.has(userId)) return
	warming.add(userId)
	try {
		const quality = requestedQuality('mp3', 128, defaultQuality())
		for (const id of snippetIds(w)) {
			const deezerId = parseId(id)?.deezerId
			if (!deezerId || cache.find(deezerId, quality)) continue
			const dl = await download.begin(deezerId, quality).catch(() => undefined)
			while (dl && !dl.done) await dl.wait()
		}
	} finally {
		warming.delete(userId)
	}
}

export const seen = (userId: number, year: number) => !!getUserPref(userId, `wrapped-aperto:${year}`)
export const markOpened = (userId: number, year: number) => setUserPref(userId, `wrapped-aperto:${year}`, String(Date.now()))

const yearListens = (userId: number | undefined, year: number) => {
	const to = `${year}-${getSetting('wrappedCutoff') ?? '11-15'}`
	return stats.load(userId).filter((l) => l.dated && l.day >= `${year}-01-01` && l.day <= to)
}

const releaseYear = (id: string) => {
	const t = cached<CTrack>(id, true)
	return t?.year ?? (t ? cached<CAlbum>(t.albumId, true)?.year : undefined)
}

/** The age of someone who grew up with this music: the minutes' median release year,
 *  `wrappedAgeOffset` years old then. */
export function listeningAge(ls: { minutes: number; released?: number }[], year: number): { age: number; era: Era } | undefined {
	const dated = ls.filter((l) => l.released && l.released > 1900 && l.released <= year).sort((a, b) => a.released! - b.released!)
	const total = dated.reduce((s, l) => s + l.minutes, 0)
	if (!total) return undefined
	let run = 0
	const median = dated.find((l) => (run += l.minutes) >= total / 2)!.released!
	const digit = median % 10
	return { age: Math.max(1, year - median + param('wrappedAgeOffset')), era: { decade: median - digit, part: digit <= 3 ? 'early' : digit <= 6 ? 'mid' : 'late' } }
}

type Metrics = { loyalty: number; repeat: number; once: number; switches: number; months: number; genres: number; topShare: number }

/** The "sound status": invented in Spotify's style (owner 12/12/2026), from how one listened. */
export type Thresholds = { married: number; situationship: number; serial: number; single: number; complicated: number }

const thresholds = (): Thresholds => ({
	married: param('wrappedMarried'),
	situationship: param('wrappedSituationship'),
	serial: param('wrappedSerial'),
	single: param('wrappedSingle'),
	complicated: param('wrappedComplicated')
})

export function soundStatus(m: Metrics, th: Thresholds = thresholds()): { key: Status; figure: number } {
	const pct = (x: number) => Math.round(x * 100)
	if (m.loyalty >= th.married) return { key: 'married', figure: pct(m.loyalty) }
	if (m.repeat >= th.situationship) return { key: 'situationship', figure: pct(m.repeat) }
	if (m.months >= 4 && m.switches / m.months >= th.serial) return { key: 'serial', figure: m.switches }
	if (m.once >= th.single) return { key: 'single', figure: pct(m.once) }
	if (m.genres >= th.complicated) return { key: 'complicated', figure: m.genres }
	return { key: 'steady', figure: pct(m.topShare) }
}

/** The "listening place": from the hours and days one listened most. */
export function listeningPlace(hours: number[], weekendShare: number): Place {
	const band = (from: number, to: number) => hours.slice(from, to).reduce((a, b) => a + b, 0)
	const bands: [Place | 'afternoon' | 'evening', number][] = [
		['night', band(0, 6)],
		['commute', band(6, 11)],
		['afternoon', band(11, 18)],
		['evening', band(18, 24)]
	]
	const peak = bands.sort((a, b) => b[1] - a[1])[0]![0]
	if (peak === 'afternoon') return weekendShare >= 0.4 ? 'kitchen' : 'desk'
	if (peak === 'evening') return weekendShare >= 0.4 ? 'dawn' : 'couch'
	return peak
}

async function build(userId: number, year: number): Promise<Wrapped> {
	const ls = yearListens(userId, year)
	const minutesOf = (l: stats.Listen) => l.track.duration / 60

	const everySong = stats.top(ls, 'track', Infinity)
	const songs = everySong.slice(0, 100)
	const first = new Map<string, string>()
	for (const l of ls) if (!first.has(l.id)) first.set(l.id, l.day)
	const artists = stats.top(ls, 'artist', 20)
	// artists and albums by minutes, as Spotify counts them
	artists.sort((a, b) => b.minutes - a.minutes)
	const album = stats.top(ls, 'album', 200).sort((a, b) => b.minutes - a.minutes)[0]

	// "Top 2% fan": the user's place among everyone on Ruscello who listened to the artist
	const everyone = yearListens(undefined, year)
	const fans = new Map<string, Map<number, number>>()
	const tops = new Set(artists.slice(0, 5).map((a) => a.id))
	for (const l of everyone)
		for (const a of l.track.artists)
			if (tops.has(a.id)) {
				const m = fans.get(a.id) ?? fans.set(a.id, new Map()).get(a.id)!
				m.set(l.userId, (m.get(l.userId) ?? 0) + minutesOf(l))
			}
	const fan = (id: string) => {
		const m = [...(fans.get(id) ?? new Map<number, number>()).entries()].sort((a, b) => b[1] - a[1])
		const rank = m.findIndex(([u]) => u === userId) + 1
		// only a share, and only among enough listeners: "2 of 2" would tell what the other one heard
		if (rank === 1) return { first: true as const }
		return rank && m.length >= param('wrappedFanMinUsers') ? { top: Math.ceil((rank / m.length) * 100) } : undefined
	}

	// Spotify's genres of the artists with most minutes
	const byArtist = new Map<string, { name: string; minutes: number }>()
	for (const l of ls) {
		const a = l.track.artists[0]
		if (!a) continue
		const e = byArtist.get(a.id) ?? byArtist.set(a.id, { name: a.name, minutes: 0 }).get(a.id)!
		e.minutes += minutesOf(l)
	}
	const ranked = [...byArtist.entries()].sort((a, b) => b[1].minutes - a[1].minutes).slice(0, param('wrappedGenreArtists'))
	const spotifyOf = new Map<string, string>()
	for (const [id, a] of ranked) {
		const sid = await spotifyArtistId(id.replace(/^ar-/, ''), a.name).catch(() => null)
		if (sid) spotifyOf.set(id, sid)
	}
	const genresOf = await artistGenres([...spotifyOf.values()]).catch(() => new Map<string, string[]>())
	const artistGenre = (id: string) => genresOf.get(spotifyOf.get(id) ?? '') ?? []
	const genreMinutes = new Map<string, number>()
	for (const l of ls)
		for (const g of artistGenre(l.track.artists[0]?.id ?? '')) genreMinutes.set(g, (genreMinutes.get(g) ?? 0) + minutesOf(l))
	const topGenres = [...genreMinutes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)

	// how one listened, for the sound status and the place
	const days = new Map<string, Map<string, number>>()
	const months = new Map<string, Map<string, number>>()
	const hours = Array<number>(24).fill(0)
	let weekend = 0
	for (const l of ls) {
		const a = l.track.artists[0]?.id ?? ''
		const d = days.get(l.day) ?? days.set(l.day, new Map()).get(l.day)!
		d.set(a, (d.get(a) ?? 0) + minutesOf(l))
		const mk = l.day.slice(0, 7)
		const mo = months.get(mk) ?? months.set(mk, new Map()).get(mk)!
		mo.set(a, (mo.get(a) ?? 0) + minutesOf(l))
		hours[l.hour]! += minutesOf(l)
		if (l.weekday >= 5) weekend += minutesOf(l)
	}
	const leader = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
	const dayLeaders = new Map<string, number>()
	for (const d of days.values()) {
		const k = leader(d)
		if (k) dayLeaders.set(k, (dayLeaders.get(k) ?? 0) + 1)
	}
	const monthLeaders = [...months.keys()].sort().map((k) => leader(months.get(k)!))
	const plays = new Map<string, number>()
	for (const l of ls) plays.set(l.id, (plays.get(l.id) ?? 0) + 1)
	const total = ls.reduce((s, l) => s + minutesOf(l), 0)

	const status = soundStatus({
		loyalty: Math.max(0, ...dayLeaders.values()) / days.size,
		repeat: songs.slice(0, 20).reduce((s, x) => s + x.listens, 0) / ls.length,
		once: [...plays.values()].filter((n) => n === 1).length / plays.size,
		switches: monthLeaders.filter((a, i) => i > 0 && a !== monthLeaders[i - 1]).length,
		months: monthLeaders.length,
		genres: genreMinutes.size,
		topShare: (artists[0]?.minutes ?? 0) / total
	})

	const age = listeningAge(
		ls.map((l) => ({ minutes: minutesOf(l), released: releaseYear(l.id) })),
		year
	)
	const lastYear = listeningAge(
		stats
			.load(userId)
			.filter((l) => l.dated && l.day.startsWith(`${year - 1}-`))
			.map((l) => ({ minutes: minutesOf(l), released: releaseYear(l.id) })),
		year - 1
	)

	return {
		v: VERSION,
		year,
		minutes: Math.round(total),
		listens: ls.length,
		songs: songs.slice(0, 20).map((s) => ({ id: s.id, title: s.name, artist: s.sub ?? '', cover: s.cover, plays: s.listens, first: first.get(s.id)! })),
		playlist: songs.map((s) => s.id),
		artists: artists.map((a) => ({ id: a.id, name: a.name, cover: a.cover, minutes: a.minutes, plays: a.listens, fan: tops.has(a.id) ? fan(a.id) : undefined })),
		album: album && { id: album.id, name: album.name, artist: album.sub ?? '', cover: album.cover, minutes: album.minutes },
		genres: {
			count: genreMinutes.size,
			top: topGenres.map(([name]) => ({
				name,
				// among every song heard: a genre can come from an artist outside the top 100 songs
				songs: everySong.filter((s) => artistGenre(s.subId ?? '').includes(name)).slice(0, 5).map((s) => s.id)
			}))
		},
		age: age && { ...age, ...(lastYear && { last: lastYear }) },
		status,
		place: listeningPlace(hours, total ? weekend / total : 0)
	}
}
