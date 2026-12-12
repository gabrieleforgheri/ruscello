import * as catalog from './catalog.ts'
import * as charts from './charts.ts'
import { getDb, getUserPref, param, setUserPref, type User } from './db.ts'
import * as library from './library.ts'
import * as playlists from './playlists.ts'

/* Smart Shuffle e mix di yG Music (/app/api/smart, /app/api/mix), come Spotify.
 *
 * - Smart Shuffle: i consigli per una playlist (una tua, 'liked' o 'dp-...').
 *   Alcuni brani della playlist fanno da semi; per ognuno il Track Mix di Deezer
 *   (catalog.trackMix, collaborative filtering). Vince chi e' consigliato da piu'
 *   semi insieme: e' quello che "sta bene con la playlist". Uno ogni tre brani.
 * - Mix: Daily Mix (gruppi di artisti che Deezer considera vicini), mix per
 *   artista e per genere. Un terzo di brani che conosci (`mixKnownPercent`), il
 *   resto nuovi, mai ascoltati: dal Track Mix dei tuoi brani del mix, o dalla
 *   classifica del genere.
 * Tutto si rifa' una volta al giorno e resta uguale fino a mezzanotte su ogni
 * dispositivo: il casuale ha per seme la data. Deezer puo' non rispondere:
 * ogni chiamata ricade su vuoto. I brani nascosti ("-") si tolgono a ogni
 * risposta, fuori dalla cache. */

export const SMART_MIN = 15
const SMART_MAX = 60
const SEEDS = 6
const KNOWN_DAYS = 90
const LIMITS = { daily: 6, artist: 6, genre: 4 }
const MIN_KNOWN = { daily: 15, artist: 5, genre: 15 }
const CLUSTER_ARTISTS = 30
const GENRE_ALBUMS = 100

const safe = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback)
const day = (now: number) => new Date(now).toISOString().slice(0, 10)

/** Un casuale ripetibile (mulberry32), con seme da una stringa. */
export function seeded(key: string): () => number {
	let h = 1779033703
	for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 3432918353)
	return () => {
		h = (h + 0x6d2b79f5) | 0
		let t = Math.imul(h ^ (h >>> 15), 1 | h)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

export function shuffle<T>(items: T[], random: () => number): T[] {
	const out = items.slice()
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[out[i], out[j]] = [out[j]!, out[i]!]
	}
	return out
}

/** Una cache che vale per il giorno: a mezzanotte si svuota. */
const cache = new Map<string, unknown>()
let cacheDay = ''
export async function daily<T>(key: string, now: number, make: () => Promise<T>): Promise<T> {
	if (cacheDay !== day(now)) {
		cache.clear()
		cacheDay = day(now)
	}
	if (!cache.has(key)) cache.set(key, make().catch((err) => (cache.delete(key), Promise.reject(err))))
	return cache.get(key) as Promise<T>
}

/** I brani consigliati dal Track Mix di piu' semi insieme, prima quelli
 *  consigliati da piu' semi, poi i piu' popolari. Mai quelli di `exclude`. */
export function vote(mixes: catalog.CTrack[][], exclude: catalog.CTrack[]): catalog.CTrack[] {
	const out = new Set([...exclude.map((t) => t.id), ...exclude.map(catalog.songKey)])
	const votes = new Map<string, { track: catalog.CTrack; n: number }>()
	for (const mix of mixes)
		for (const t of new Map(mix.map((t) => [catalog.songKey(t), t])).values()) {
			const key = catalog.songKey(t)
			if (out.has(t.id) || out.has(key)) continue
			const v = votes.get(key)
			if (v) v.n++
			else votes.set(key, { track: t, n: 1 })
		}
	return [...votes.values()].sort((a, b) => b.n - a.n || (b.track.popularity ?? 0) - (a.track.popularity ?? 0)).map((v) => v.track)
}

/* ---------- Smart Shuffle ---------- */

/** The one spelling of a Smart Shuffle / Recommended source, or undefined: `05`, `0x5` or junk
 *  would each be a new cache entry and new Deezer calls (security review 07/10/2026). */
export function contextKey(id: string): string | undefined {
	return id === 'liked' || /^dp-[1-9]\d{0,15}$/.test(id) || /^[1-9]\d{0,15}$/.test(id) ? id : undefined
}

/** I brani di una sorgente dello Smart Shuffle, o undefined se non la vedi. */
export async function contextTracks(user: User, contextId: string): Promise<catalog.CTrack[] | undefined> {
	if (contextId === 'liked') return library.load<catalog.CTrack>([...library.starredIds(user.id).keys()].filter((id) => id.startsWith('tr-')))
	if (catalog.parseId(contextId)?.kind === 'playlist') return (await catalog.getAlbum(contextId))?.tracks
	return playlists.get(contextId, user)?.tracks
}

export async function smartPicks(user: User, contextId: string, now = Date.now()): Promise<catalog.CTrack[]> {
	const picks = await daily(`smart:${user.id}:${contextId}`, now, async () => {
		const tracks = await contextTracks(user, contextId)
		// not visible: not cached either, or junk ids would fill the cache until midnight
		if (!tracks) throw new Error('Sorgente non visibile')
		if (tracks.length < SMART_MIN) return []
		const seeds = shuffle(tracks, seeded(`${day(now)}:${contextId}`)).slice(0, SEEDS)
		let mixes = await Promise.all(seeds.map((t) => safe(catalog.trackMix(t.id), [])))
		// senza Track Mix: i brani migliori degli artisti simili, come getSimilarSongs2
		if (!mixes.some((m) => m.length)) {
			const related = await Promise.all(seeds.map((t) => safe(catalog.getSimilarArtists(t.artistId, 4), [])))
			mixes = await Promise.all([...new Set(related.flat().map((a) => a.id))].map((id) => safe(catalog.getArtistTop(id, 5), [])))
		}
		const all = vote(mixes, tracks)
		if (!all.length) throw new Error('Nessun consiglio da Deezer')
		return all.slice(0, Math.min(SMART_MAX, Math.ceil(tracks.length / 3)))
	})
	// fuori dalla cache: i nascosti col "-" e i brani entrati intanto nella playlist col "+"
	const out = new Set([...library.hiddenIn(user.id, contextId), ...library.snoozed(user.id, now), ...((await contextTracks(user, contextId)) ?? []).flatMap((t) => [t.id, catalog.songKey(t)])])
	return picks.filter((t) => !out.has(t.id) && !out.has(catalog.songKey(t)))
}

/** Dopo un "+": altri `n` brani simili a quello, non ancora consigliati ne' nella playlist. */
export async function smartMore(user: User, contextId: string, trackId: string, n = 3, now = Date.now()): Promise<catalog.CTrack[]> {
	const [tracks, picks, mix] = await Promise.all([contextTracks(user, contextId), smartPicks(user, contextId, now), catalog.trackMix(trackId)])
	const hidden = new Set([...library.hiddenIn(user.id, contextId), ...library.snoozed(user.id, now)])
	return vote([mix], [...(tracks ?? []), ...picks])
		.filter((t) => !hidden.has(t.id))
		.slice(0, n)
}

/* ---------- Recommended ---------- */

/** "Recommended" under an own playlist, like Spotify: songs that go with it (Track Mix of
 *  `recommendedSeeds` of its songs, voted), `recommendedCount` at a time; `page` is how many
 *  times "Refresh" was pressed, and wraps around. Ranked once a day like Smart Shuffle; songs
 *  added since are dropped at every answer. Unlike Smart Shuffle it works from one song. */
export async function recommended(user: User, contextId: string, page = 0, now = Date.now()): Promise<catalog.CTrack[]> {
	const ranked = await daily(`rec:${user.id}:${contextId}`, now, async () => {
		const tracks = await contextTracks(user, contextId)
		if (!tracks) throw new Error('Sorgente non visibile')
		if (!tracks.length) return []
		const seeds = shuffle(tracks, seeded(`${day(now)}:rec:${contextId}`)).slice(0, param('recommendedSeeds'))
		const all = vote(await Promise.all(seeds.map((t) => safe(catalog.trackMix(t.id), []))), tracks)
		if (!all.length) throw new Error('Nessun consiglio da Deezer')
		return all
	})
	// made private (or deleted) since this morning: nothing from the cached ranking
	const now_ = await contextTracks(user, contextId)
	if (!now_) return []
	const inside = new Set([...now_.flatMap((t) => [t.id, catalog.songKey(t)]), ...library.snoozed(user.id, now)])
	const left = ranked.filter((t) => !inside.has(t.id) && !inside.has(catalog.songKey(t)))
	const n = param('recommendedCount')
	if (left.length <= n) return left
	const start = (page * n) % left.length
	return [...left.slice(start), ...left.slice(0, start)].slice(0, n)
}

/* ---------- Autoplay ---------- */

/** Autoplay, like Spotify (owner's choice, 07/10/2026): when the queue runs out yG Music asks
 *  for songs like the last ones it played (`seeds`, newest last): their Track Mix, voted, never
 *  one of `exclude` (the queue) nor the seeds; `autoplayCount` of them. With no Track Mix, the
 *  top songs of artists similar to the last one. Not cached: Track Mix answers are memoised. */
export async function autoplay(userId: number, seeds: string[], exclude: string[], now = Date.now()): Promise<catalog.CTrack[]> {
	const tracks = library.load<catalog.CTrack>(seeds.slice(-param('autoplaySeeds')))
	if (!tracks.length) return []
	let mixes = await Promise.all(tracks.map((t) => safe(catalog.trackMix(t.id), [])))
	if (!mixes.some((m) => m.length)) {
		const related = await safe(catalog.getSimilarArtists(tracks.at(-1)!.artistId, 6), [])
		mixes = await Promise.all(related.map((a) => safe(catalog.getArtistTop(a.id, 5), [])))
	}
	const out = new Set([...exclude, ...library.snoozed(userId, now)])
	return vote(mixes, tracks)
		.filter((t) => !out.has(t.id))
		.slice(0, param('autoplayCount'))
}

/* ---------- What's New ---------- */

/** "What's New", like Spotify's bell (owner, 07/10/2026): albums and singles of the artists the
 *  user follows released in the last `whatsNewDays`, newest first, at most `whatsNewMax`. At most
 *  `whatsNewArtists` artists (the latest followed). Each artist is fetched once a day (failures
 *  too), so a follow/unfollow shows up at once, like Spotify (owner, 08/10/2026), and costs at most
 *  one new artist (security review 08/10/2026: follow/unfollow spam must not re-fetch them all). */
export async function whatsNew(userId: number, now = Date.now()): Promise<catalog.CAlbum[]> {
	const followed = [...library.starredIds(userId)].filter(([id]) => id.startsWith('ar-')).sort((a, b) => b[1] - a[1]).slice(0, param('whatsNewArtists')).map(([id]) => id)
	const since = new Date(now - param('whatsNewDays') * 86_400_000).toISOString().slice(0, 10)
	const today = new Date(now).toISOString().slice(0, 10)
	const lists = await Promise.all(followed.map((id) => daily(`novita:${id}`, now, () => safe(catalog.getArtist(id), undefined))))
	const seen = new Set<string>()
	return lists
		.flatMap((l) => l?.albums ?? [])
		.filter((a) => a.releaseDate && a.releaseDate >= since && a.releaseDate <= today && !seen.has(a.id) && (seen.add(a.id), true))
		.sort((a, b) => b.releaseDate!.localeCompare(a.releaseDate!))
		.slice(0, param('whatsNewMax'))
}

/* ---------- Radio ---------- */

/* "Go to song radio" / "Go to artist radio", like Spotify: a read-only playlist page
 * `mx-radio-<tr-|ar-id>` (owner's choice, 07/10/2026). Song: the song first, then its
 * Track Mix (and the top songs of similar artists if that is thin). Artist: the artist's
 * top songs mixed with those of similar artists, the artist's best one first. `radioSize`
 * songs, the same for everyone all day; saved to the library like a mix. */
const RADIO = 'mx-radio-'
/** One spelling per radio: `tr-04` would be a new cache entry and new Deezer calls (security review 07/10/2026). */
export const radioKey = (id: string) => (/^mx-radio-(tr|ar)-[1-9]\d{0,15}$/.test(id) ? id : undefined)

/** In order, each song once (by id and by title+artist), none of `exclude`. */
export function uniq(tracks: catalog.CTrack[], exclude: catalog.CTrack[] = []): catalog.CTrack[] {
	const seen = new Set(exclude.flatMap((t) => [t.id, catalog.songKey(t)]))
	return tracks.filter((t) => !seen.has(t.id) && !seen.has(catalog.songKey(t)) && (seen.add(t.id), seen.add(catalog.songKey(t)), true))
}

async function radioCard(id: string): Promise<MixCard | undefined> {
	if (!radioKey(id)) return undefined
	const seed = catalog.parseId(id.slice(RADIO.length))
	if (seed?.kind === 'track') {
		const t = await catalog.getTrack(id.slice(RADIO.length))
		return t && { id, kind: 'radio', name: t.title, artists: [t.artist], coverArt: t.albumId }
	}
	if (seed?.kind === 'artist') {
		const a = catalog.cached<catalog.CArtist>(id.slice(RADIO.length), true) ?? (await catalog.getArtist(id.slice(RADIO.length)))?.artist
		return a && { id, kind: 'radio', name: a.name, artists: [a.name], coverArt: a.id }
	}
	return undefined
}

async function radio(id: string, now: number) {
	const found = await radioCard(id)
	if (!found) return undefined
	const seedId = id.slice(RADIO.length)
	const size = param('radioSize')
	const songs = await daily(`radio:${id}`, now, async () => {
		const random = seeded(`${day(now)}:${id}`)
		const similar = async (artistId: string, n: number) =>
			(await Promise.all((await safe(catalog.getSimilarArtists(artistId, 8), [])).map((a) => safe(catalog.getArtistTop(a.id, n), [])))).flat()
		if (seedId.startsWith('tr-')) {
			const seed = await catalog.getTrack(seedId)
			if (!seed) return []
			let rest = uniq(await safe(catalog.trackMix(seedId), []), [seed])
			if (rest.length < size - 1) rest = [...rest, ...uniq(shuffle(await similar(seed.artistId, 5), random), [seed, ...rest])]
			return [seed, ...rest.slice(0, size - 1)]
		}
		const own = await safe(catalog.getArtistTop(seedId, 20), [])
		const others = shuffle(await similar(seedId, 6), random)
		const mixed = shuffle([...own.slice(1, Math.ceil(size / 3)), ...others], random)
		return uniq([...own.slice(0, 1), ...mixed]).slice(0, size)
	})
	return { ...found, songs }
}

/* ---------- mix ---------- */

export type MixKind = 'daily' | 'artist' | 'genre' | 'radio' | 'discover' | 'radar' | 'repeat' | 'rewind' | 'chart' | 'blend' | 'daylist'
/** The daylist's one id (src/daylist.ts): it changes during the day, not its id. */
export const DAYLIST = 'mx-daylist'
/** Un mix come lo vede la Home: `name` e' il numero, l'artista o il genere,
 *  il titolo lo compone l'app nella sua lingua. `artists` i nomi principali,
 *  `coverArt` l'artista principale (la sua foto, da getCoverArt). */
export type MixCard = { id: string; kind: MixKind; name: string; artists: string[]; coverArt: string }
type Mix = MixCard & { known: string[] }

/** I brani che conosci, pesati: ascolti degli ultimi KNOWN_DAYS giorni,
 *  e i "mi piace" come due ascolti. */
export function knownTracks(userId: number, now = Date.now()): Map<string, number> {
	const rows = getDb()
		.prepare(`SELECT entity_id AS id, COUNT(*) AS n FROM listens WHERE user_id = ? AND at >= ? AND entity_id LIKE 'tr-%' GROUP BY entity_id`)
		.all(userId, now - KNOWN_DAYS * 86_400_000) as { id: string; n: number }[]
	const weight = new Map(rows.map((r) => [r.id, r.n]))
	for (const id of library.starredIds(userId).keys()) if (id.startsWith('tr-')) weight.set(id, (weight.get(id) ?? 0) + 2)
	// excluded from the taste profile: their plays do not make mixes
	for (const id of library.tasteExcluded(userId)) weight.delete(id)
	return weight
}

/** Of `tracks`, in order, the new ones for the user: never played nor liked (owner, 12/10/2026,
 *  like Spotify), not snoozed nor excluded from the taste profile. */
export function unheard(userId: number, now: number, tracks: catalog.CTrack[]): catalog.CTrack[] {
	const known = new Set([...library.playStats(userId).keys(), ...library.starredIds(userId).keys(), ...library.snoozed(userId, now), ...library.tasteExcluded(userId)])
	return uniq(tracks, library.load<catalog.CTrack>([...known].filter((id) => id.startsWith('tr-')))).filter((t) => !known.has(t.id))
}

/** Gruppi di artisti: due stanno insieme se uno e' fra i simili dell'altro. */
// ponytail: componenti connesse dei "related", clustering vero se i gruppi escono sbagliati
export function clusters(artists: string[], related: Map<string, string[]>): string[][] {
	const parent = new Map(artists.map((a) => [a, a]))
	const root = (a: string): string => (parent.get(a) === a ? a : root(parent.get(a)!))
	for (const a of artists) for (const b of related.get(a) ?? []) if (parent.has(b)) parent.set(root(b), root(a))
	const groups = new Map<string, string[]>()
	for (const a of artists) groups.set(root(a), [...(groups.get(root(a)) ?? []), a])
	return [...groups.values()]
}

async function buildMixes(userId: number, now: number): Promise<Mix[]> {
	const weight = knownTracks(userId, now)
	const tracks = library.load<catalog.CTrack>([...weight.keys()]).filter((t) => t.artistId)
	const byWeight = (ids: string[]) => ids.toSorted((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0))
	const group = (key: (t: catalog.CTrack) => string | undefined) => {
		const out = new Map<string, string[]>()
		for (const t of tracks) {
			const k = key(t)
			if (k) out.set(k, [...(out.get(k) ?? []), t.id])
		}
		return out
	}
	const sum = (ids: string[]) => ids.reduce((n, id) => n + (weight.get(id) ?? 0), 0)
	const names = (ids: string[]) => [...new Set(library.load<catalog.CTrack>(byWeight(ids)).map((t) => t.artist))].slice(0, 3)

	const byArtist = group((t) => t.artistId)
	const artistMixes: Mix[] = [...byArtist]
		.filter(([, ids]) => ids.length >= MIN_KNOWN.artist)
		.sort((a, b) => sum(b[1]) - sum(a[1]))
		.slice(0, LIMITS.artist)
		.map(([artistId, ids]) => ({ id: `mx-${artistId}`, kind: 'artist', name: catalog.cached<catalog.CTrack>(ids[0]!, true)!.artist, artists: [], coverArt: artistId, known: byWeight(ids) }))
	// un mix artista ha anche i tuoi brani dei suoi simili: in testa i suoi
	await Promise.all(
		artistMixes.map(async (m) => {
			const similar = new Set((await safe(catalog.getSimilarArtists(m.id.slice(3), 20), [])).map((a) => a.id))
			const theirs = byWeight([...byArtist].filter(([a]) => similar.has(a)).flatMap(([, ids]) => ids))
			m.known = [...m.known, ...theirs]
			m.artists = names(m.known)
		})
	)

	// il genere Deezer lo dice solo sull'album intero: si chiedono gli album dei
	// brani piu' ascoltati che non l'hanno ancora, e restano in cache (entities)
	// ponytail: al massimo GENRE_ALBUMS album per volta; oltre, i generi arrivano nei giorni dopo
	const noGenre = [...new Set(library.load<catalog.CTrack>(byWeight(tracks.map((t) => t.id))).filter((t) => !t.genre).map((t) => t.albumId))]
		.filter((a) => a && !catalog.cached<catalog.CAlbum>(a, true)?.genre)
		.slice(0, GENRE_ALBUMS)
	await Promise.all(noGenre.map((a) => safe(catalog.getAlbum(a), undefined)))
	const genreOf = (t: catalog.CTrack) => t.genre ?? catalog.cached<catalog.CAlbum>(t.albumId, true)?.genre
	const genreIds = new Map((await safe(catalog.genres(), [])).map((g) => [g.name, g.id]))
	const genreMixes: Mix[] = [...group(genreOf)]
		.filter(([g, ids]) => ids.length >= MIN_KNOWN.genre && genreIds.has(g))
		.sort((a, b) => sum(b[1]) - sum(a[1]))
		.slice(0, LIMITS.genre)
		.map(([g, ids]) => {
			const top = catalog.cached<catalog.CTrack>(byWeight(ids)[0]!, true)!
			return { id: `mx-g-${genreIds.get(g)}`, kind: 'genre', name: g, artists: names(ids), coverArt: top.artistId, known: byWeight(ids) }
		})

	const topArtists = [...byArtist].sort((a, b) => sum(b[1]) - sum(a[1])).slice(0, CLUSTER_ARTISTS).map(([a]) => a)
	const related = new Map(
		await Promise.all(topArtists.map(async (a) => [a, (await safe(catalog.getSimilarArtists(a, 20), [])).map((s) => s.id)] as const))
	)
	const dailyMixes: Mix[] = clusters(topArtists, related)
		.map((artists) => artists.flatMap((a) => byArtist.get(a) ?? []))
		.filter((ids) => ids.length >= MIN_KNOWN.daily)
		.sort((a, b) => sum(b) - sum(a))
		.slice(0, LIMITS.daily)
		.map((ids, i) => {
			const top = catalog.cached<catalog.CTrack>(byWeight(ids)[0]!, true)!
			return { id: `mx-daily-${i + 1}`, kind: 'daily', name: String(i + 1), artists: names(ids), coverArt: top.artistId, known: byWeight(ids) }
		})
	const all = [...dailyMixes, ...artistMixes, ...genreMixes]
	// la copertina e' la foto dell'artista: uno conosciuto solo da un brano non ce l'ha ancora
	const noPhoto = [...new Set(all.map((m) => m.coverArt))].filter((a) => !catalog.cached<catalog.CArtist>(a, true)?.cover)
	await Promise.all(noPhoto.map((a) => safe(catalog.getArtist(a), undefined)))
	return all
}

const mixesOf = (userId: number, now: number) => daily(`mixes:${userId}`, now, () => buildMixes(userId, now))
const card = ({ known: _, ...c }: Mix): MixCard => c

const SAVED = 'mix-salvati'
export const savedMixes = (userId: number): string[] => JSON.parse(getUserPref(userId, SAVED) ?? '[]')
/** Saves only a mix the user has today, a valid radio or a chart of the setting, at most `savedMixesMax`; false otherwise. */
export async function saveMix(userId: number, id: string, on: boolean, now = Date.now()): Promise<boolean> {
	const rest = savedMixes(userId).filter((m) => m !== id)
	if (on && id !== DAYLIST && !radioKey(id) && !isWeekly(id) && !charts.chartCode(id) && !(await mixesOf(userId, now)).some((m) => m.id === id)) return false
	setUserPref(userId, SAVED, JSON.stringify(on ? [id, ...rest].slice(0, param('savedMixesMax')) : rest))
	return true
}

/* ---------- Discover Weekly, Release Radar ---------- */

/* Like Spotify (owner, 07-08/10/2026): two lists per user that turn over once a week on the
 * Europe/Rome day (`discoverWeeklyDay` Monday, `releaseRadarDay` Friday) and stay the same all
 * week, songs heard meanwhile included: built at the first visit of the week and stored in
 * `user_prefs` `settimanale:<id>`. In the "Fatti per te" shelf, before the Daily Mixes. */
const romeDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(now)
/** The date (Rome) of the last `weekday` (0 Sunday … 6 Saturday) on or before `now`. */
export function weekOf(now: number, weekday: number): string {
	const t = Date.parse(`${romeDay(now)}T00:00:00Z`)
	return new Date(t - ((new Date(t).getUTCDay() - weekday + 7) % 7) * 86_400_000).toISOString().slice(0, 10)
}

/** Discover Weekly: songs the user never heard nor liked, voted from the Track Mix of their most
 *  heard songs (`discoverWeeklySeeds`, drawn among twice as many), `discoverWeeklySize` of them. */
async function discoverWeekly(userId: number, now: number, week: string): Promise<catalog.CTrack[]> {
	const weight = knownTracks(userId, now)
	const top = [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)!).slice(0, param('discoverWeeklySeeds') * 2)
	const seeds = shuffle(top, seeded(`${week}:dw:${userId}`)).slice(0, param('discoverWeeklySeeds'))
	if (!seeds.length) return []
	const mixes = await Promise.all(seeds.map((id) => safe(catalog.trackMix(id), [])))
	return unheard(userId, now, vote(mixes, [])).slice(0, param('discoverWeeklySize'))
}

/** Release Radar: the best `releaseRadarPerRelease` songs of each release, newest first, of the
 *  followed and most played artists, out in the `releaseRadarDays` up to the radar's day. */
async function releaseRadar(userId: number, now: number, week: string): Promise<catalog.CTrack[]> {
	const followed = [...library.starredIds(userId)].filter(([id]) => id.startsWith('ar-')).sort((a, b) => b[1] - a[1]).map(([id]) => id)
	const played = [...library.playStatsBy(userId, 'artistId', true)].sort((a, b) => b[1].count - a[1].count).slice(0, RADAR_PLAYED).map(([id]) => id)
	const artists = [...new Set([...followed, ...played])].slice(0, param('whatsNewArtists'))
	const since = new Date(Date.parse(week) - (param('releaseRadarDays') - 1) * 86_400_000).toISOString().slice(0, 10)
	const lists = await Promise.all(artists.map((id) => daily(`novita:${id}`, now, () => safe(catalog.getArtist(id), undefined))))
	const seen = new Set<string>()
	const releases = lists
		.flatMap((l) => l?.albums ?? [])
		.filter((a) => a.releaseDate && a.releaseDate >= since && a.releaseDate <= week && !seen.has(a.id) && (seen.add(a.id), true))
		.sort((a, b) => b.releaseDate!.localeCompare(a.releaseDate!))
		.slice(0, param('releaseRadarSize'))
	const best = await Promise.all(
		releases.map(async (a) => ((await safe(catalog.getAlbum(a.id), undefined))?.tracks ?? []).toSorted((x, y) => (y.popularity ?? 0) - (x.popularity ?? 0)).slice(0, param('releaseRadarPerRelease')))
	)
	return uniq(best.flat()).slice(0, param('releaseRadarSize'))
}
const RADAR_PLAYED = 50

/* ---------- On Repeat, Repeat Rewind ---------- */

/* Like Spotify (owner, 12/10/2026). On Repeat: the songs played most in the last `onRepeatDays`,
 * at least `onRepeatMinPlays` times. Repeat Rewind: the ones played most before those days and not
 * heard since, so a song is never in both. `onRepeatSize` / `repeatRewindSize` songs in a mixed
 * order, not a ranking; rebuilt every `onRepeatRefreshDays` and fixed in between, stored like the
 * weekly lists. Only listens with a real date are counted: the totals rebuilt from `plays` all
 * carry the date of the last play (they still say a song was heard lately). No list under
 * `onRepeatMinSongs` songs. */
/** The first day (Rome) of the `days`-long period `now` falls in. */
export function periodOf(now: number, days: number): string {
	const d = Date.parse(`${romeDay(now)}T00:00:00Z`) / 86_400_000
	return new Date((d - (d % days)) * 86_400_000).toISOString().slice(0, 10)
}

const repeat = (rewind: boolean) => async (userId: number, now: number, period: string): Promise<catalog.CTrack[]> => {
	const since = now - param('onRepeatDays') * 86_400_000
	const counted = `FROM listens WHERE user_id = ? AND source != 'plays' AND entity_id LIKE 'tr-%'`
	const rows = (
		rewind
			? getDb()
					.prepare(`SELECT entity_id AS id ${counted} AND at < ? AND entity_id NOT IN (SELECT entity_id FROM listens WHERE user_id = ? AND at >= ?) GROUP BY entity_id ORDER BY COUNT(*) DESC, MAX(at) DESC`)
					.all(userId, since, userId, since)
			: getDb().prepare(`SELECT entity_id AS id ${counted} AND at >= ? GROUP BY entity_id HAVING COUNT(*) >= ? ORDER BY COUNT(*) DESC, MAX(at) DESC`).all(userId, since, param('onRepeatMinPlays'))
	) as { id: string }[]
	const out = new Set([...library.snoozed(userId, now), ...library.tasteExcluded(userId)])
	const top = library.load<catalog.CTrack>(rows.map((r) => r.id).filter((id) => !out.has(id))).slice(0, param(rewind ? 'repeatRewindSize' : 'onRepeatSize'))
	// ponytail: disjoint only when both are built at the same moment; if one was empty and comes days later a song can be in both until the next period
	return top.length >= param('onRepeatMinSongs') ? shuffle(top, seeded(`${period}:${rewind ? 'rw' : 'or'}:${userId}`)) : []
}
const repeatPeriod = (now: number) => periodOf(now, param('onRepeatRefreshDays'))

/** The lists built once per period and stored. `forYou` of `/mix` carries only the first two:
 *  yG Music for iPhone up to 2.0.2 cannot read a kind it does not know (see `mixList`). */
const WEEKLY = {
	'mx-dw': { kind: 'discover', period: (now: number) => weekOf(now, param('discoverWeeklyDay')), build: discoverWeekly },
	'mx-rr': { kind: 'radar', period: (now: number) => weekOf(now, param('releaseRadarDay')), build: releaseRadar },
	'mx-or': { kind: 'repeat', period: repeatPeriod, build: repeat(false) },
	'mx-rw': { kind: 'rewind', period: repeatPeriod, build: repeat(true) }
} as const
type WeeklyId = keyof typeof WEEKLY
const isWeekly = (id: string): id is WeeklyId => Object.hasOwn(WEEKLY, id)

/** This week's songs of a weekly list, built and stored at the first ask of the week. */
async function weeklySongs(userId: number, id: WeeklyId, now: number): Promise<string[]> {
	const week = WEEKLY[id].period(now)
	const pref = `settimanale:${id}`
	const stored = JSON.parse(getUserPref(userId, pref) ?? 'null') as { week: string; ids: string[] } | null
	if (stored?.week === week) return stored.ids
	// ponytail: an empty week (Deezer down, no plays yet) is retried the next day, not at every visit
	return daily(`${pref}:${userId}:${week}`, now, async () => {
		const ids = (await WEEKLY[id].build(userId, now, week)).map((t) => t.id)
		if (ids.length) setUserPref(userId, pref, JSON.stringify({ week, ids }))
		return ids
	})
}

async function weekly(userId: number, id: WeeklyId, now: number) {
	const songs = library.load<catalog.CTrack>(await weeklySongs(userId, id, now).catch(() => []))
	if (!songs.length) return undefined
	const card: MixCard = { id, kind: WEEKLY[id].kind, name: '', artists: [...new Set(songs.map((t) => t.artist))].slice(0, 3), coverArt: songs[0]!.albumId || songs[0]!.id }
	const out = library.snoozed(userId, now)
	return { ...card, songs: songs.filter((t) => !out.has(t.id)) }
}
const weeklyCards = async (userId: number, now: number) =>
	(await Promise.all((Object.keys(WEEKLY) as WeeklyId[]).map((id) => weekly(userId, id, now)))).filter((w) => !!w).map(({ songs: _, ...c }) => c)

/** Le file della Home e i mix salvati (quelli che oggi esistono). The kinds born after yG Music
 *  2.0.2 for iPhone travel in their own keys (`repeat`, `charts`, `savedMore`): that app fails to
 *  read the whole answer when one of the lists it knows holds a kind it does not. */
export async function mixList(userId: number, now = Date.now()) {
	const [all, stored] = await Promise.all([mixesOf(userId, now), weeklyCards(userId, now)])
	const of = (kind: MixKind) => all.filter((m) => m.kind === kind).map(card)
	const forYou = stored.filter((m) => m.kind === 'discover' || m.kind === 'radar')
	const repeat = stored.filter((m) => !forYou.includes(m))
	const top = charts.chartCards(now)
	const saved = savedMixes(userId)
	const radios = (await Promise.all(saved.filter((id) => radioKey(id)).slice(0, param('savedMixesMax')).map((id) => radioCard(id).catch(() => undefined)))).filter((c) => !!c)
	return {
		forYou, repeat, charts: top, daily: of('daily'), artist: of('artist'), genre: of('genre'),
		saved: [...forYou.filter((m) => saved.includes(m.id)), ...all.filter((m) => saved.includes(m.id)).map(card), ...radios],
		savedMore: [...repeat, ...top].filter((m) => saved.includes(m.id))
	}
}

/** Two lists as one, the shorter spread evenly through the longer: one known, two new, one known… */
export function blend<T>(a: T[], b: T[]): T[] {
	const out: T[] = []
	let i = 0
	let j = 0
	// next comes the list that is behind its share
	while (i < a.length || j < b.length) out.push(j >= b.length || (i < a.length && i * b.length <= j * a.length) ? a[i++]! : b[j++]!)
	return out
}

/** Un mix coi suoi brani, o undefined se oggi non c'e'. */
export async function mix(userId: number, id: string, now = Date.now()) {
	if (id.startsWith(RADIO)) {
		const r = await radio(id, now)
		if (!r) return r
		// the radio is the same for everyone; the snoozed songs are each user's
		const out = library.snoozed(userId, now)
		return { ...r, songs: r.songs.filter((t, i) => i === 0 || !out.has(t.id)) }
	}
	if (isWeekly(id)) return weekly(userId, id, now)
	// the same for everyone: snoozed songs stay in a chart
	if (charts.chartCode(id)) return charts.chart(id, now)
	const found = (await mixesOf(userId, now)).find((m) => m.id === id)
	if (!found) return undefined
	const songs = await daily(`mix:${userId}:${id}`, now, async () => {
		const random = seeded(`${day(now)}:${id}`)
		const size = param('mixSize')
		const want = Math.min(found.known.length, Math.round((size * param('mixKnownPercent')) / 100))
		// i piu' ascoltati sono sempre dentro, il resto a sorte
		const top = found.known.slice(0, Math.ceil(want / 2))
		const rest = shuffle(found.known.slice(top.length), random)
		const known = (n: number) => shuffle([...top, ...rest.slice(0, Math.max(0, n - top.length))], random)
		// le novita' di un genere dalla sua classifica: il Track Mix non dice il genere
		const similar =
			found.kind === 'genre'
				? shuffle(await safe(catalog.tracksByGenre(found.name, 100, 0), []), random)
				: vote(await Promise.all(known(want).slice(0, param('mixFreshSeeds')).map((t) => safe(catalog.trackMix(t), []))), [])
		const fresh = unheard(userId, now, similar).slice(0, size - want)
		// few new songs from Deezer: the mix is filled with known ones, not shortened
		return blend(library.load<catalog.CTrack>(known(size - fresh.length)), fresh)
	})
	const out = library.snoozed(userId, now)
	return { ...card(found), songs: songs.filter((t) => !out.has(t.id)) }
}
