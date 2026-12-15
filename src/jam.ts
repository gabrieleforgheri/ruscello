import { randomBytes, timingSafeEqual } from 'node:crypto'
import express, { type Request, type Response, type Router } from 'express'
import * as catalog from './catalog.ts'
import { getDb, param } from './db.ts'

/* Jam, like Spotify's (owner 12/12/2026): one Ruscello user hosts, the others add songs to the
 * same queue and, when the host lets them ("Let others change what's playing", on by default),
 * play, pause and skip. The host's app plays and owns the queue: it publishes what plays here,
 * guests' songs and commands go to it. Ruscello users may listen remotely, each on their own
 * device in sync, or in person; guests without an account join only in person (no audio is ever
 * served to them). A Jam ends when its host ends or leaves it, when the host's app is gone for
 * `jamHostGraceMinutes`, or after `jamMaxHours`: its link dies with it. All in memory. */

export type Mode = 'host' | 'remote' | 'person'
/** A song as the apps show it (a Subsonic song from the host's app, or built here). */
export type Song = { id: string; title: string; artist?: string; coverArt?: string; duration?: number; cover?: string } & Record<string, unknown>
type Person = { id: string; name: string; avatar: string | null; userId?: number; mode: Mode; secret?: string; streams: Set<Response>; away?: ReturnType<typeof setTimeout> }
type Entry = { song: Song; by?: string; key?: number }
type Jam = {
	id: string
	host: number
	created: number
	ends: number
	allow: boolean
	people: Map<string, Person>
	state: { current?: Entry; position: number; playing: boolean; at: number; queue: Entry[] }
	endTimer: ReturnType<typeof setTimeout>
	graceTimer?: ReturnType<typeof setTimeout>
	/** guest searches in the last minute, all guests together (leaving and joining again gives none) */
	searches: number[]
}

const jams = new Map<string, Jam>()
const token = (n: number) => randomBytes(n).toString('base64url')
const validId = (id: string) => /^[A-Za-z0-9_-]{16}$/.test(id)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

const userInfo = (id: number) => getDb().prepare('SELECT username, avatar FROM users WHERE id = ?').get(id) as { username: string; avatar: string | null } | undefined

/** The cover of a song as a public image address, for guests without an account (no /rest). */
function coverOf(song: Song): string | undefined {
	const t = catalog.cached<catalog.CTrack>(song.id, true)
	const url = t?.cover ?? (t ? catalog.cached<catalog.CAlbum>(t.albumId, true)?.cover : undefined)
	return url?.replace(/\/\d+x\d+-/, '/300x300-')
}

const slim = (s: Song): Song => ({ id: s.id, title: str(s.title, 300), artist: str(s.artist, 300), coverArt: typeof s.coverArt === 'string' ? s.coverArt.slice(0, 100) : undefined, duration: Number(s.duration) || 0, cover: coverOf(s) })

/** What every participant sees. */
function view(j: Jam) {
	const host = userInfo(j.host)
	return {
		id: j.id,
		host: { name: host?.username ?? '?', avatar: host?.avatar ?? null },
		allow: j.allow,
		ends: j.ends,
		people: [...j.people.values()].map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, mode: p.mode, guest: p.userId === undefined })),
		current: j.state.current,
		position: j.state.position,
		playing: j.state.playing,
		at: j.state.at,
		queue: j.state.queue
	}
}

function send(p: Person, event: string, data: unknown) {
	const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
	for (const s of p.streams) {
		// a client that does not read: drop it rather than buffer every state for it
		if (s.writableLength > STREAM_BUFFER) (s.destroy(), p.streams.delete(s))
		else s.write(line)
	}
}
const STREAM_BUFFER = 1 << 20
/** Event streams per person (a few tabs or a reconnect overlapping the old one, not thousands). */
const MAX_STREAMS = 3
const broadcast = (j: Jam) => {
	const v = view(j)
	for (const p of j.people.values()) send(p, 'state', v)
}
const hostOf = (j: Jam) => [...j.people.values()].find((p) => p.mode === 'host')!

export function end(id: string) {
	const j = jams.get(id)
	if (!j) return
	jams.delete(id)
	clearTimeout(j.endTimer)
	clearTimeout(j.graceTimer)
	for (const p of j.people.values()) {
		clearTimeout(p.away)
		send(p, 'end', {})
		for (const s of p.streams) s.end()
	}
}

function remove(j: Jam, pid: string) {
	const p = j.people.get(pid)
	if (!p) return
	if (p.mode === 'host') return end(j.id)
	j.people.delete(pid)
	clearTimeout(p.away)
	send(p, 'end', { removed: true })
	for (const s of p.streams) s.end()
	broadcast(j)
}

/** The user is gone or may not listen any more: out of every Jam, and the ones they host end. */
export function disconnect(userId: number) {
	for (const j of [...jams.values()]) for (const p of [...j.people.values()]) if (p.userId === userId) remove(j, p.id)
}

/** The live Jam hosted by this user, if any. */
export const hostedBy = (userId: number) => [...jams.values()].find((j) => j.host === userId)

export function create(userId: number, now = Date.now()): Jam {
	const old = hostedBy(userId)
	if (old) return old
	const id = token(12)
	const u = userInfo(userId)
	const host: Person = { id: token(9), name: u?.username ?? '?', avatar: u?.avatar ?? null, userId, mode: 'host', streams: new Set() }
	const ends = now + param('jamMaxHours') * 3_600_000
	const j: Jam = { id, host: userId, created: now, ends, allow: true, people: new Map([[host.id, host]]), state: { position: 0, playing: false, at: now, queue: [] }, endTimer: setTimeout(() => end(id), ends - now), searches: [] }
	j.endTimer.unref?.()
	hostGone(j) // until the host's app opens its event stream
	jams.set(id, j)
	return j
}

function join(j: Jam, person: Omit<Person, 'id' | 'streams' | 'away'>): Person | undefined {
	if (person.userId !== undefined) {
		const already = [...j.people.values()].find((p) => p.userId === person.userId)
		if (already) {
			if (already.mode !== 'host') already.mode = person.mode
			broadcast(j)
			return already
		}
	}
	if (j.people.size >= param('jamMaxPeople')) return undefined
	const p: Person = { ...person, id: token(9), streams: new Set() }
	j.people.set(p.id, p)
	guestGone(j, p) // until the guest's page opens its event stream
	broadcast(j)
	return p
}

/** The host's app is gone: the Jam waits a little for it (a reload, a tunnel), then ends. */
function hostGone(j: Jam) {
	clearTimeout(j.graceTimer)
	j.graceTimer = setTimeout(() => end(j.id), param('jamHostGraceMinutes') * 60_000)
	j.graceTimer.unref?.()
}
/** A guest without an account whose page is closed frees their place after a while. */
function guestGone(j: Jam, p: Person) {
	if (p.userId !== undefined) return
	clearTimeout(p.away)
	p.away = setTimeout(() => remove(j, p.id), param('jamGuestGraceMinutes') * 60_000)
	p.away.unref?.()
}

function stream(j: Jam, p: Person, req: Request, res: Response) {
	if (p.streams.size >= MAX_STREAMS) return void res.status(429).json({ error: 'troppe' })
	res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
	res.flushHeaders()
	p.streams.add(res)
	if (p.mode === 'host') clearTimeout(j.graceTimer)
	clearTimeout(p.away)
	send(p, 'hello', { me: p.id, mode: p.mode })
	send(p, 'state', view(j))
	const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
	req.on('close', () => {
		clearInterval(ping)
		p.streams.delete(res)
		if (p.streams.size || !jams.has(j.id) || !j.people.has(p.id)) return
		if (p.mode === 'host') hostGone(j)
		else guestGone(j, p)
	})
}

/** Songs by id, as the host's app plays them: built by app.ts for the host's account. */
export type SongMaker = (userId: number, tracks: catalog.CTrack[]) => Promise<Song[]>

async function add(j: Jam, p: Person, ids: unknown, make: SongMaker): Promise<boolean> {
	if (!Array.isArray(ids)) return false
	const guest = p.userId === undefined
	const wanted = ids.filter((x): x is string => typeof x === 'string' && /^tr-[1-9]\d{0,15}$/.test(x)).slice(0, guest ? 5 : 50)
	if (!wanted.length) return false
	// a guest adds what their search found, already known here: no Deezer call per id for them
	const get = (id: string) => (guest ? Promise.resolve(catalog.cached<catalog.CTrack>(id, true)) : catalog.getTrack(id).catch(() => undefined))
	const tracks = (await Promise.all(wanted.map(get))).filter((t): t is catalog.CTrack => !!t)
	if (!tracks.length) return false
	send(hostOf(j), 'add', { songs: await make(j.host, tracks), by: p.id })
	return true
}

const COMMANDS = new Set(['play', 'pause', 'next', 'previous', 'seek', 'jump'])
function command(j: Jam, p: Person, body: { name?: unknown; value?: unknown }): number {
	const name = String(body.name)
	if (!COMMANDS.has(name)) return 400
	if (!j.allow && p.mode !== 'host') return 403
	const value = typeof body.value === 'number' && Number.isFinite(body.value) ? body.value : undefined
	send(hostOf(j), 'cmd', { name, value, by: p.id })
	return 204
}

/** What the host's app says plays: song, time, pause and the queue ahead with who added what. */
function publish(j: Jam, body: Record<string, unknown>) {
	const entry = (e: unknown): Entry | undefined => {
		const x = e as { song?: Song; by?: unknown; key?: unknown }
		if (!x?.song || typeof x.song.id !== 'string') return undefined
		const by = typeof x.by === 'string' && j.people.has(x.by) ? x.by : undefined
		return { song: slim(x.song), by, key: typeof x.key === 'number' ? x.key : undefined }
	}
	const queue = Array.isArray(body.queue) ? body.queue.slice(0, param('jamQueueShown')).map(entry).filter((e): e is Entry => !!e) : []
	j.state = { current: entry(body.current), position: Number(body.position) || 0, playing: body.playing === true, at: Date.now(), queue }
	broadcast(j)
}

const found = (req: Request) => {
	const id = String(req.params.id)
	return validId(id) ? jams.get(id) : undefined
}

/** The routes of Ruscello users, under /app/api (already signed in). */
export function memberRoutes(api: Router, make: SongMaker) {
	const me = (j: Jam, req: Request) => [...j.people.values()].find((p) => p.userId === req.user!.id)
	api.post('/jam', (req, res) => {
		res.json({ id: create(req.user!.id).id })
	})
	api.get('/jam/:id', (req, res) => {
		const j = found(req)
		if (!j) return void res.status(404).json({ error: 'jam' })
		const p = me(j, req)
		res.json({ host: view(j).host, mode: p?.mode ?? null })
	})
	api.post('/jam/:id/entra', (req, res) => {
		const j = found(req)
		if (!j) return void res.status(404).json({ error: 'jam' })
		const mode: Mode = req.body?.mode === 'remote' ? 'remote' : 'person'
		const u = userInfo(req.user!.id)
		const p = join(j, { name: u?.username ?? '?', avatar: u?.avatar ?? null, userId: req.user!.id, mode })
		if (!p) return void res.status(409).json({ error: 'piena' })
		res.json({ me: p.id, mode: p.mode })
	})
	api.get('/jam/:id/eventi', (req, res) => {
		const j = found(req)
		const p = j && me(j, req)
		if (!j || !p) return void res.status(404).json({ error: 'jam' })
		stream(j, p, req, res)
	})
	api.post('/jam/:id/stato', (req, res) => {
		const j = found(req)
		if (!j || j.host !== req.user!.id) return void res.status(404).json({ error: 'jam' })
		publish(j, (req.body ?? {}) as Record<string, unknown>)
		res.status(204).end()
	})
	api.post('/jam/:id/aggiungi', async (req, res) => {
		const j = found(req)
		const p = j && me(j, req)
		if (!j || !p) return void res.status(404).json({ error: 'jam' })
		res.status((await add(j, p, req.body?.ids, make)) ? 204 : 400).end()
	})
	api.post('/jam/:id/comando', (req, res) => {
		const j = found(req)
		const p = j && me(j, req)
		if (!j || !p) return void res.status(404).json({ error: 'jam' })
		res.status(command(j, p, req.body ?? {})).end()
	})
	api.put('/jam/:id/impostazioni', (req, res) => {
		const j = found(req)
		if (!j || j.host !== req.user!.id) return void res.status(404).json({ error: 'jam' })
		if (typeof req.body?.allow === 'boolean') j.allow = req.body.allow
		broadcast(j)
		res.status(204).end()
	})
	api.delete('/jam/:id/persone/:pid', (req, res) => {
		const j = found(req)
		if (!j || j.host !== req.user!.id) return void res.status(404).json({ error: 'jam' })
		remove(j, String(req.params.pid))
		res.status(204).end()
	})
	api.post('/jam/:id/esci', (req, res) => {
		const j = found(req)
		const p = j && me(j, req)
		if (j && p) remove(j, p.id)
		res.status(204).end()
	})
}

/** The routes of guests without an account, under /app/jam-ospiti: no session, a secret per
 *  guest in a header (in the query only for the event stream, which cannot send headers). */
export function guestRouter(make: SongMaker): Router {
	const r = express.Router()
	const guest = (j: Jam, raw: unknown): Person | undefined => {
		const [pid, secret] = String(raw ?? '').split('.')
		const p = pid ? j.people.get(pid) : undefined
		if (!p?.secret || !secret) return undefined
		const a = Buffer.from(secret), b = Buffer.from(p.secret)
		return a.length === b.length && timingSafeEqual(a, b) ? p : undefined
	}
	/** One more guest search or add in this Jam's minute, if the budget allows it. */
	const budget = (j: Jam) => {
		const now = Date.now()
		j.searches = j.searches.filter((t) => t > now - 60_000)
		if (j.searches.length >= param('jamGuestSearchesPerMinute')) return false
		j.searches.push(now)
		return true
	}
	/** The key in the header; in the query only for the event stream, which cannot send headers. */
	const auth = (req: Request, res: Response, query = false): [Jam, Person] | undefined => {
		const j = found(req)
		const p = j && guest(j, query ? req.query.chiave : req.get('x-jam-ospite'))
		if (!j || !p) return void res.status(404).json({ error: 'jam' })
		return [j, p]
	}
	r.get('/:id', (req, res) => {
		const j = found(req)
		if (!j) return void res.status(404).json({ error: 'jam' })
		res.json({ host: view(j).host })
	})
	r.post('/:id/entra', (req, res) => {
		const j = found(req)
		if (!j) return void res.status(404).json({ error: 'jam' })
		const name = str(req.body?.name, 40)
		if (!name) return void res.status(400).json({ error: 'nome' })
		const secret = token(18)
		const p = join(j, { name, avatar: null, mode: 'person', secret })
		if (!p) return void res.status(409).json({ error: 'piena' })
		res.json({ key: `${p.id}.${secret}` })
	})
	r.get('/:id/eventi', (req, res) => {
		const a = auth(req, res, true)
		if (a) stream(a[0], a[1], req, res)
	})
	r.post('/:id/aggiungi', async (req, res) => {
		const a = auth(req, res)
		if (a && !budget(a[0])) return void res.status(429).json({ error: 'troppe' })
		if (a) res.status((await add(a[0], a[1], req.body?.ids, make)) ? 204 : 400).end()
	})
	r.post('/:id/comando', (req, res) => {
		const a = auth(req, res)
		if (a) res.status(command(a[0], a[1], req.body ?? {})).end()
	})
	r.post('/:id/esci', (req, res) => {
		const a = auth(req, res)
		if (a) remove(a[0], a[1].id)
		if (a) res.status(204).end()
	})
	// search, only songs, Deezer only (no Spotify on the owner's account for guests): a few a
	// minute for all the guests of a Jam together
	r.get('/:id/cerca', async (req, res) => {
		const a = auth(req, res)
		if (!a) return
		const j = a[0]
		const q = str(req.query.q, 100)
		if (!q) return void res.json({ songs: [] })
		if (!budget(j)) return void res.status(429).json({ error: 'troppe' })
		const found = await catalog.search(q, { tracks: 20, artists: 0, albums: 0, playlists: 0 }, undefined, false).catch(() => undefined)
		res.json({ songs: (found?.tracks ?? []).map((t) => slim({ id: t.id, title: t.title, artist: t.artist, duration: t.duration })) })
	})
	return r
}

export function _reset() {
	for (const id of [...jams.keys()]) end(id)
}
