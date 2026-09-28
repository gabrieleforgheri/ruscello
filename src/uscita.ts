import { Agent, ProxyAgent, fetch, setGlobalDispatcher, type Dispatcher } from 'undici'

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

/** Re-tests the direct exit, at most once every 30 seconds, so it can be
 *  called on every Deezer error without a second thought. */
export async function checkExit() {
	if (!proxy || Date.now() - checkedAt < 30_000) return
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
	setInterval(checkExit, 5 * 60_000).unref()
}
