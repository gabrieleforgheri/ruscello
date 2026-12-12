import { randomBytes } from 'node:crypto'
import * as catalog from './catalog.ts'
import { getDb, param, type User } from './db.ts'
import * as library from './library.ts'
import { daily, knownTracks, seeded, shuffle, uniq, unheard, vote, type MixCard } from './mixes.ts'

/* Blend, like Spotify's (owner 12/12/2026): two Ruscello users' tastes in one list, made
 * again every day. It exists only once the invited one accepts: the owner gets a link
 * (`/app/blend/<token>`), the guest opens it and accepts; until then nobody sees anybody's
 * taste. Either can leave, and then the Blend is gone for both. */

type Row = { id: number; owner: number; guest: number | null; token: string | null; created_at: number }

const PREFIX = 'mx-blend-'
export const blendKey = (id: string) => (/^mx-blend-[1-9]\d{0,9}$/.test(id) ? Number(id.slice(PREFIX.length)) : undefined)

const user = (id: number) => getDb().prepare('SELECT id, username, avatar FROM users WHERE id = ?').get(id) as Pick<User, 'id' | 'username'> & { avatar: string | null } | undefined
const person = (id: number) => {
	const u = user(id)
	return { name: u?.username ?? '?', avatar: u?.avatar ?? null }
}

const mine = (userId: number) => getDb().prepare('SELECT * FROM blends WHERE (owner = ? OR guest = ?) AND guest IS NOT NULL ORDER BY id').all(userId, userId) as Row[]
const other = (b: Row, userId: number) => (b.owner === userId ? b.guest! : b.owner)

/** A new invite link, or the one not yet accepted. At most `blendMax` Blends and invites. */
export function invite(userId: number): string | undefined {
	const open = getDb().prepare('SELECT token FROM blends WHERE owner = ? AND guest IS NULL').get(userId) as { token: string } | undefined
	if (open && openInvite(open.token)) return open.token
	getDb().prepare('DELETE FROM blends WHERE owner = ? AND guest IS NULL').run(userId)
	const count = (getDb().prepare('SELECT count(*) AS n FROM blends WHERE owner = ? OR guest = ?').get(userId, userId) as { n: number }).n
	if (count >= param('blendMax')) return undefined
	const token = randomBytes(18).toString('base64url')
	getDb().prepare('INSERT INTO blends (owner, guest, token, created_at) VALUES (?, NULL, ?, ?)').run(userId, token, Date.now())
	return token
}

const validToken = (token: string) => /^[A-Za-z0-9_-]{24}$/.test(token)
/** An open invite still valid: a link left in a chat does not open one's taste months later. */
const openInvite = (token: string) =>
	getDb().prepare('SELECT * FROM blends WHERE token = ? AND guest IS NULL AND created_at > ?').get(token, Date.now() - param('blendInviteDays') * 86_400_000) as Row | undefined

/** Who invites, for the page of the link; undefined when the link is no longer valid. */
export function inviteOf(token: string, userId: number): { from: { name: string; avatar: string | null }; mine: boolean } | undefined {
	if (!validToken(token)) return undefined
	const b = openInvite(token)
	return b && { from: person(b.owner), mine: b.owner === userId }
}

/** Accepts the invite: the Blend's mix id, or undefined (link gone, one's own, too many). */
export function accept(token: string, userId: number): string | undefined {
	if (!validToken(token)) return undefined
	const b = openInvite(token)
	if (!b || b.owner === userId) return undefined
	// the two already have one: that one, and the link is used up
	const already = mine(userId).find((x) => other(x, userId) === b.owner)
	if (already) {
		getDb().prepare('DELETE FROM blends WHERE id = ?').run(b.id)
		return PREFIX + already.id
	}
	const count = (getDb().prepare('SELECT count(*) AS n FROM blends WHERE owner = ? OR guest = ?').get(userId, userId) as { n: number }).n
	if (count >= param('blendMax')) return undefined
	getDb().prepare('UPDATE blends SET guest = ?, token = NULL WHERE id = ? AND guest IS NULL').run(userId, b.id)
	return PREFIX + b.id
}

/** Leaves a Blend: it is gone for both. */
export function leave(id: string, userId: number): boolean {
	const n = blendKey(id)
	if (!n) return false
	return getDb().prepare('DELETE FROM blends WHERE id = ? AND (owner = ? OR guest = ?)').run(n, userId, userId).changes > 0
}

function cardOf(b: Row, userId: number, cover = ''): MixCard {
	return { id: PREFIX + b.id, kind: 'blend', name: person(other(b, userId)).name, artists: [], coverArt: cover }
}

/** The user's Blends for `GET /mix` (`blends`, a key of its own: older apps read `kind` as a closed list). */
export const blendCards = (userId: number): MixCard[] => mine(userId).map((b) => cardOf(b, userId))

/** Each one's songs by weight, heaviest first. */
const ranked = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)

/** How alike two tastes are, 0–100: the cosine of their artists' weights. Taken to its square
 *  root, like a percentage people read: two strangers share little (cos 0.1 → 32%). */
export function tasteMatch(a: Map<string, number>, b: Map<string, number>): number {
	let dot = 0
	let na = 0
	let nb = 0
	for (const [k, v] of a) {
		na += v * v
		dot += v * (b.get(k) ?? 0)
	}
	for (const v of b.values()) nb += v * v
	return na && nb ? Math.round(Math.sqrt(dot / Math.sqrt(na * nb)) * 100) : 0
}

const byArtist = (known: Map<string, number>) => {
	const out = new Map<string, number>()
	for (const t of library.load<catalog.CTrack>([...known.keys()])) out.set(t.artistId, (out.get(t.artistId) ?? 0) + (known.get(t.id) ?? 0))
	return out
}

/** The Blend with its songs, each with who brought it, or undefined (not one's own). */
export async function blendMix(userId: number, id: string, now = Date.now()) {
	const n = blendKey(id)
	const b = n ? mine(userId).find((x) => x.id === n) : undefined
	if (!b) return undefined
	const a = b.owner
	const g = b.guest!
	const { songs, match } = await daily(`blend:${b.id}:${b.owner}:${b.guest}:${b.created_at}`, now, async () => {
		const ka = knownTracks(a, now)
		const kg = knownTracks(g, now)
		const random = seeded(`${new Date(now).toISOString().slice(0, 10)}:${id}`)
		const size = param('blendSize')
		// songs both love first, then one each in turn, then new ones from both tastes
		const both = ranked(new Map([...ka].filter(([k]) => kg.has(k)).map(([k, v]) => [k, v + kg.get(k)!])))
		const fresh = Math.round((size * param('blendFreshPercent')) / 100)
		const common = both.slice(0, Math.round((size - fresh) / 3))
		const each = Math.ceil((size - fresh - common.length) / 2)
		const pick = (k: Map<string, number>, theirs: Map<string, number>) => {
			const own = ranked(k).filter((x) => !theirs.has(x))
			const top = own.slice(0, Math.ceil(each / 2))
			return [...top, ...shuffle(own.slice(top.length), random).slice(0, each - top.length)]
		}
		const fromA = pick(ka, kg)
		const fromG = pick(kg, ka)
		const turns: { id: string; by: number[] }[] = common.map((x) => ({ id: x, by: [a, g] }))
		for (let i = 0; i < Math.max(fromA.length, fromG.length); i++) {
			if (fromA[i]) turns.push({ id: fromA[i]!, by: [a] })
			if (fromG[i]) turns.push({ id: fromG[i]!, by: [g] })
		}
		const mixes = await Promise.all([...fromA.slice(0, 3), ...fromG.slice(0, 3)].map((t) => catalog.trackMix(t).catch(() => [])))
		const news = unheard(a, now, unheard(g, now, vote(mixes, []))).slice(0, fresh)
		const loaded = new Map(library.load<catalog.CTrack>(turns.map((x) => x.id)).map((t) => [t.id, t]))
		const known = turns.filter((x) => loaded.has(x.id)).map((x) => ({ track: loaded.get(x.id)!, by: x.by }))
		// the new ones spread through the list, brought by both
		const out: { track: catalog.CTrack; by: number[] }[] = []
		const step = news.length ? Math.max(1, Math.floor(known.length / news.length)) : Infinity
		known.forEach((k, i) => {
			out.push(k)
			if ((i + 1) % step === 0 && news.length) out.push({ track: news.shift()!, by: [a, g] })
		})
		for (const t of news) out.push({ track: t, by: [a, g] })
		const songs = uniq(out.map((x) => x.track)).map((t) => ({ id: t.id, by: out.find((x) => x.track.id === t.id)!.by }))
		return { songs, match: tasteMatch(byArtist(ka), byArtist(kg)) }
	})
	const tracks = new Map(library.load<catalog.CTrack>(songs.map((s) => s.id)).map((t) => [t.id, t]))
	const people = new Map([a, g].map((u) => [u, person(u)]))
	const first = tracks.get(songs[0]?.id ?? '')
	return {
		...cardOf(b, userId, first?.albumId ?? ''),
		match,
		people: [person(userId), person(other(b, userId))],
		songs: songs.filter((s) => tracks.has(s.id)).map((s) => ({ track: tracks.get(s.id)!, by: s.by.map((u) => people.get(u)).filter((p) => !!p) }))
	}
}
