import dc from 'node:diagnostics_channel'
import { setTimeout as sleep } from 'node:timers/promises'
import { Agent, Pool, ProxyAgent, fetch, setGlobalDispatcher, type Dispatcher } from 'undici'
import { param } from './db.ts'

/** Akamai, in front of Deezer, can block the server's IP: 403 with an HTML
 *  page on every deezer.com host (seen 28/09/2026). Requests to
 *  *.deezer.com leave through the first exit that answers, in the owner's
 *  order (28/09): the VPN (DEEZER_VPN, gluetun's HTTP proxy), changing VPN
 *  server when Deezer blocks its IP; then direct; last the proxy at home
 *  (DEEZER_PROXY). Everything else, audio included (dzcdn.net), always goes
 *  direct. Both Node's fetch and lucida's (undici 6) use the global
 *  dispatcher, so no caller needs to know. */
const DEEZER = /(^|\.)deezer\.com$/
const HOUR = 3_600_000
export type Via = 'vpn' | 'diretta' | 'casa'
const ORDER: Via[] = ['vpn', 'diretta', 'casa']
const exits = new Map<Via, Dispatcher>([['diretta', new Agent()]])
let via: Via = 'diretta'
/** the exit in use answered 403 at the last check: no exit works */
let blocked = false
/** bumps whenever requests to Deezer start leaving from another IP */
let gen = 0
let checkedAt = 0
let running: Promise<void> | undefined
let onChange: (() => unknown) | undefined
/** gluetun's control server, set only with a long enough key */
let controlUrl: string | undefined
/** VPN server changes, the IP left behind (the blocked one) */
const rotations: { at: number; ip?: string }[] = []

/** No request waits more than `outgoingTimeoutSeconds` for an answer, or for its next bytes: undici's
 *  own limit is 5 minutes, and with the VPN stuck searches and songs hung for that long. */
const limited = (opts: Dispatcher.DispatchOptions): Dispatcher.DispatchOptions => {
	const ms = param('outgoingTimeoutSeconds') * 1000
	return { ...opts, headersTimeout: ms, bodyTimeout: ms }
}

/** The opening of the tunnel (CONNECT) waits on its own pool, with the same limit. */
class TunnelPool extends Pool {
	dispatch(opts: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
		return super.dispatch(limited(opts), handler)
	}
}
export const proxy = (uri: string) => new ProxyAgent({ uri, clientFactory: (origin, opts) => new TunnelPool(origin, opts) })

export class Uscita extends Agent {
	dispatch(asked: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
		const opts = limited(asked)
		if (via !== 'diretta' && DEEZER.test(new URL(String(opts.origin)).hostname)) return exits.get(via)!.dispatch(opts, handler)
		return super.dispatch(opts, handler)
	}
}

/** true blocked, false free, undefined unknown (network down, tunnel down, timeout). */
async function isBlocked(dispatcher: Dispatcher) {
	try {
		const res = await fetch('https://www.deezer.com/ajax/gw-light.php?method=deezer.getUserData&input=3&api_version=1.0&api_token=', {
			method: 'POST',
			body: '{}',
			dispatcher,
			signal: AbortSignal.timeout(10_000)
		})
		await res.body?.cancel()
		return res.status === 403
	} catch {
		return undefined
	}
}

/** gluetun's control server (DEEZER_VPN_CONTROL, key DEEZER_VPN_KEY). */
async function control(path: string, body?: object) {
	const res = await fetch(`${controlUrl}${path}`, {
		method: body ? 'PUT' : 'GET',
		headers: { 'X-API-Key': process.env.DEEZER_VPN_KEY ?? '', 'Content-Type': 'application/json' },
		body: body && JSON.stringify(body),
		dispatcher: exits.get('diretta'),
		signal: AbortSignal.timeout(10_000)
	})
	if (!res.ok) throw new Error(`gluetun ${path}: HTTP ${res.status}`)
	return (await res.json()) as Record<string, unknown>
}

async function vpnIp() {
	try {
		return ((await control('/v1/publicip/ip')).public_ip as string) || undefined
	} catch {
		return undefined
	}
}

/** Whether the VPN may change server now: at least `minMs` after the last
 *  change and fewer than `perHour` changes in the last hour. */
export function mayRotate(times: number[], now: number, minMs: number, perHour: number) {
	const last = times.at(-1)
	return (last === undefined || now - last >= minMs) && times.filter((t) => now - t < HOUR).length < perHour
}

/** Asks gluetun for another server (it picks one at random among the allowed
 *  ones on every restart) and waits for the tunnel. false: not allowed now or
 *  gluetun did not answer. */
async function rotate() {
	if (!controlUrl) return false
	const now = Date.now()
	if (!mayRotate(rotations.map((r) => r.at), now, param('vpnRotateMinutes') * 60_000, param('vpnRotatePerHour'))) return false
	const ip = await vpnIp()
	rotations.push({ at: now, ip })
	if (rotations.length > 20) rotations.shift()
	console.log(`[uscita] Deezer blocca l'IP della VPN ${ip ?? '?'}: cambio server`)
	try {
		await control('/v1/vpn/status', { status: 'stopped' })
		await control('/v1/vpn/status', { status: 'running' })
	} catch (err) {
		console.log(`[uscita] cambio server non riuscito: ${(err as Error).message}`)
		return false
	}
	gen++
	const until = Date.now() + param('vpnReconnectSeconds') * 1000
	while (Date.now() < until) {
		await sleep(2000)
		if ((await isBlocked(exits.get('vpn')!)) !== undefined) break
	}
	return true
}

async function choose() {
	const before = gen
	let found = false
	for (const next of ORDER) {
		const dispatcher = exits.get(next)
		if (!dispatcher) continue
		let now = await isBlocked(dispatcher)
		if (now && next === 'vpn' && (await rotate())) now = await isBlocked(dispatcher)
		if (now !== false) continue
		found = true
		if (next !== via) {
			console.log(`[uscita] Deezer ora esce ${next === 'diretta' ? 'diretto' : `da ${next === 'vpn' ? 'VPN' : 'casa'}`}`)
			via = next
			gen++
		}
		break
	}
	// no exit answers: stay where we are, and callers stop retrying
	blocked = !found
	if (!found) console.log('[uscita] nessuna uscita verso Deezer risponde')
	// a new IP: the accounts log in again from there
	if (gen !== before) onChange?.()
}

/** Re-picks the exit, at most once every `exitRecheckSeconds`, so it can be
 *  called on every Deezer error without a second thought. Concurrent callers
 *  share one check (a VPN server change can take `vpnReconnectSeconds`). */
export function checkExit() {
	if (running || exits.size < 2 || Date.now() - checkedAt < param('exitRecheckSeconds') * 1000) return running ?? Promise.resolve()
	checkedAt = Date.now()
	return (running = choose().finally(() => (running = undefined)))
}

export function exitVia() {
	return via
}

/** changes when requests to Deezer leave from another IP: a caller that got a
 *  403 retries at once if a checkExit() moved it */
export function exitGen() {
	return gen
}

/** The Italian VPN exit, for Spotify's search: from the VPS (Germany) it answers for
 *  the German market. Undefined without a VPN. */
let vpnForSpotify: Dispatcher | undefined
export const italianExit = (): Dispatcher | undefined =>
	exits.get('vpn') ?? (process.env.DEEZER_VPN ? (vpnForSpotify ??= proxy(process.env.DEEZER_VPN)) : undefined)

/** every exit answered 403 at the last check */
export function exitBlocked() {
	return blocked
}

/** For the admin home: the exit, the VPN's IP now and its server changes. */
export async function exitStatus() {
	return {
		via,
		vpn: exits.has('vpn') ? { ip: controlUrl ? await vpnIp() : undefined, rotations } : undefined
	}
}

/** changed: what to redo when the IP changes (the account logins). */
export async function startExit(changed: () => unknown) {
	if (process.env.DEEZER_VPN) exits.set('vpn', proxy(process.env.DEEZER_VPN))
	// an empty or short key would leave gluetun's control open on the network
	if (process.env.DEEZER_VPN_CONTROL && (process.env.DEEZER_VPN_KEY ?? '').length >= 32) controlUrl = process.env.DEEZER_VPN_CONTROL
	else if (process.env.DEEZER_VPN_CONTROL) console.log('[uscita] DEEZER_VPN_KEY manca o è corta (min 32): niente cambi di server VPN')
	if (process.env.DEEZER_PROXY) exits.set('casa', proxy(process.env.DEEZER_PROXY))
	setGlobalDispatcher(new Uscita()) // also with one exit only: the time limit is here
	if (exits.size < 2) return
	await checkExit()
	onChange = changed
	const again = () => setTimeout(() => void checkExit().finally(again), param('exitCheckMinutes') * 60_000).unref()
	again()
}

/* Requests to Deezer by kind, in hourly buckets for the last 24 hours: which
 * part of Ruscello spends the quota (admin home). Undici's diagnostics channel
 * sees every request, Node's fetch and lucida's alike, retries included. */
type Count = { n: number; vpn: number; casa: number }
const hours = new Map<number, Map<string, Count>>()

/** api /artist/:id/top, gw song.getData, audio, immagini; undefined if not Deezer. */
export function trafficKind(url: URL): string | undefined {
	const host = url.hostname
	// ids and isrc:CODE fold, so the kinds stay a short fixed list
	if (host === 'api.deezer.com') return `api ${url.pathname.replace(/\/[^/]*[\d:][^/]*/g, '/:id')}`
	if (host === 'www.deezer.com' && url.pathname.startsWith('/ajax/gw-light')) return `gw ${url.searchParams.get('method') ?? '?'}`
	if (/(^|\.)dzcdn\.net$/.test(host)) return host.includes('images') ? 'immagini' : 'audio'
	if (DEEZER.test(host)) return host
}

dc.subscribe('undici:request:create', (message) => {
	const { origin, path } = (message as { request: { origin: unknown; path: string } }).request
	let url: URL
	try {
		url = new URL(path, String(origin))
	} catch {
		return
	}
	const kind = trafficKind(url)
	if (!kind) return
	const hour = Math.floor(Date.now() / HOUR)
	let bucket = hours.get(hour)
	if (!bucket) {
		hours.set(hour, (bucket = new Map()))
		for (const h of hours.keys()) if (h <= hour - 24) hours.delete(h)
	}
	const count = bucket.get(kind) ?? { n: 0, vpn: 0, casa: 0 }
	count.n++
	if (via !== 'diretta' && DEEZER.test(url.hostname)) count[via]++
	bucket.set(kind, count)
})

export function deezerTraffic() {
	const now = Math.floor(Date.now() / HOUR)
	const rows = new Map<string, { kind: string; hour: number; day: number; vpn: number; casa: number }>()
	for (const [hour, bucket] of hours)
		for (const [kind, { n, vpn, casa }] of bucket) {
			const row = rows.get(kind) ?? { kind, hour: 0, day: 0, vpn: 0, casa: 0 }
			row.day += n
			row.vpn += vpn
			row.casa += casa
			if (hour === now) row.hour += n
			rows.set(kind, row)
		}
	return [...rows.values()].sort((a, b) => b.day - a.day)
}
