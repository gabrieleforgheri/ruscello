import dc from 'node:diagnostics_channel'
import { Agent, ProxyAgent, fetch, setGlobalDispatcher, type Dispatcher } from 'undici'
import { param } from './db.ts'

/** Akamai, in front of Deezer, can block the server's IP: 403 with an HTML
 *  page on every deezer.com host (VPS, 28/09/2026). From home it works,
 *  so with DEEZER_PROXY (an HTTP proxy at home) requests to *.deezer.com go
 *  through it while the direct exit stays blocked; everything else, audio
 *  included (dzcdn.net), always goes direct. Both Node's fetch and lucida's
 *  (undici 6) use the global dispatcher, so no caller needs to know. */
const DEEZER = /(^|\.)deezer\.com$/
const direct = new Agent()
let proxy: ProxyAgent | undefined
let blocked = false
let checkedAt = 0
let onChange: (() => unknown) | undefined

class Uscita extends Agent {
	dispatch(opts: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
		if (blocked && proxy && DEEZER.test(new URL(String(opts.origin)).hostname)) return proxy.dispatch(opts, handler)
		return super.dispatch(opts, handler)
	}
}

/** true blocked, false free, undefined unknown (network down, timeout). */
async function directBlocked() {
	try {
		const res = await fetch('https://www.deezer.com/ajax/gw-light.php?method=deezer.getUserData&input=3&api_version=1.0&api_token=', {
			method: 'POST',
			body: '{}',
			dispatcher: direct,
			signal: AbortSignal.timeout(10_000)
		})
		await res.body?.cancel()
		return res.status === 403
	} catch {
		return undefined
	}
}

/** Re-tests the direct exit, at most once every `exitRecheckSeconds`, so it
 *  can be called on every Deezer error without a second thought. */
export async function checkExit() {
	if (!proxy || Date.now() - checkedAt < param('exitRecheckSeconds') * 1000) return
	checkedAt = Date.now()
	const now = await directBlocked()
	if (now === undefined || now === blocked) return
	blocked = now
	console.log(blocked ? `[uscita] Deezer blocca l'IP del server: passo dal proxy ${new URL(process.env.DEEZER_PROXY!).host}` : '[uscita] Deezer risponde di nuovo diretto')
	onChange?.()
}

export function exitVia() {
	return blocked ? 'proxy' : 'diretta'
}

/** changed: what to redo when the route flips (the account logins). */
export async function startExit(changed: () => unknown) {
	const url = process.env.DEEZER_PROXY
	if (!url) return
	proxy = new ProxyAgent(url)
	setGlobalDispatcher(new Uscita())
	await checkExit()
	onChange = changed
	const again = () => setTimeout(() => void checkExit().finally(again), param('exitCheckMinutes') * 60_000).unref()
	again()
}

/* Requests to Deezer by kind, in hourly buckets for the last 24 hours: which
 * part of Ruscello spends the quota (admin home). Undici's diagnostics channel
 * sees every request, Node's fetch and lucida's alike, retries included. */
const HOUR = 3_600_000
const hours = new Map<number, Map<string, { n: number; proxy: number }>>()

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
	const count = bucket.get(kind) ?? { n: 0, proxy: 0 }
	count.n++
	if (blocked && proxy && DEEZER.test(url.hostname)) count.proxy++
	bucket.set(kind, count)
})

export function deezerTraffic() {
	const now = Math.floor(Date.now() / HOUR)
	const rows = new Map<string, { kind: string; hour: number; day: number; proxy: number }>()
	for (const [hour, bucket] of hours)
		for (const [kind, { n, proxy }] of bucket) {
			const row = rows.get(kind) ?? { kind, hour: 0, day: 0, proxy: 0 }
			row.day += n
			row.proxy += proxy
			if (hour === now) row.hour += n
			rows.set(kind, row)
		}
	return [...rows.values()].sort((a, b) => b.day - a.day)
}
