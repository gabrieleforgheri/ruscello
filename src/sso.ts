import { createHash, randomBytes } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { authorizeUrl, cookies, exchangeCode, OidcError, oidcConfig, origin, seal, sealed } from './oidc.ts'
import { createAppPassword, createWebSession, deleteAppPassword, deleteWebSession, listAppPasswords, listUsers, param, setUserAvatar, webSessionUser, type User } from './db.ts'
import { userForIdentity } from './portale.ts'

/* yG Music (app.ts, /app/) si apre col login di yrb4g.com, senza password
 * per le app:
 *   1. /auth/login e /auth/callback fanno il code flow con authentik
 *      (application `musica-web`, blueprint 200 nel repo yG) e aprono una
 *      sessione qui, in `web_sessions`, con un cookie HttpOnly;
 *   2. le chiamate a /rest dall'app portano il cookie, e auth.ts riconosce la
 *      sessione (sessionUser) prima di guardare u e t+s.
 * Le app Subsonic del telefono non hanno il cookie e restano sulle password
 * per le app.
 *
 * CHI ENTRA: il gruppo svc-musica, ricontrollato qui sul claim `groups`.
 * L'application su authentik NON ha una policy sul gruppo, di proposito: chi
 * non e' nel gruppo vedrebbe la pagina di errore di authentik, e un utente
 * normale non deve mai vedere pagine di authentik tranne il login. Lo
 * fermiamo qui, con una pagina nostra.
 *
 * SE AUTHENTIK E' GIU' yG Music non si apre (le app Subsonic si'): non c'e'
 * piu' un modulo con utente e password nel browser (era quello di Feishin,
 * tolto il 24/09/2026). */

const COOKIE = 'ruscello_web'
const FLOW = 'ruscello_web_oidc'

export const webSsoConfig = () => oidcConfig('WEB_OIDC', 'svc-musica')

/** Solo se la richiesta viene dal player stesso. Il cookie e' SameSite=Lax,
 *  quindi arriva anche con un link aperto da un altro sito; e le chiamate
 *  Subsonic che cambiano qualcosa (deletePlaylist, star) sono GET. Un link a
 *  /rest/deletePlaylist su un'altra pagina non deve poter usare la sessione.
 *  Sec-Fetch-Site lo mette il browser e una pagina non lo puo' falsificare;
 *  senza (browser molto vecchi) niente sessione. */
export function sessionUser(req: Request): User | undefined {
	if (!webSsoConfig() || req.get('sec-fetch-site') !== 'same-origin') return undefined
	const token = cookies(req)[COOKIE]
	return token ? webSessionUser(token) : undefined
}

/** Come sopra, ma per la pagina stessa: una navigazione da un link ha
 *  Sec-Fetch-Site "cross-site" o "none", e il player si deve aprire lo stesso. */
export function pageSession(req: Request): { user: User; token: string } | undefined {
	const token = cookies(req)[COOKIE]
	const user = token && webSsoConfig() ? webSessionUser(token) : undefined
	return user && token ? { user, token } : undefined
}

const redirectUri = (req: Request) => `${origin(req)}/auth/callback`

/** Dove tornare dopo il login: solo le pagine della web app (app.ts). Un
 *  indirizzo qualsiasi farebbe del login un rimando verso altri siti
 *  ("//altro.sito" e' un indirizzo assoluto per il browser). */
export function backTo(path: unknown): string {
	return typeof path === 'string' && /^\/app\/[^\\]*$/.test(path) && !path.startsWith('/app//') ? path : '/app/'
}
const secure = (req: Request) => origin(req).startsWith('https:')

/** Una pagina piccola e nostra, per i due casi in cui non si apre il player. */
function page(res: Response, status: number, title: string, text: string, links: [string, string][], form?: { action: string; field: string; value: string; button: string }) {
	const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
	res
		.status(status)
		.type('html')
		.set('Cache-Control', 'no-store')
		.send(
			`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="icon" href="/brand/favicon.ico"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font:16px/1.5 system-ui,sans-serif}main{max-width:420px;padding:24px;text-align:center}img{width:72px}h1{font-size:22px}p{color:#bbb}a{display:inline-block;margin:6px;padding:10px 18px;border-radius:999px;background:rgb(29,185,84);color:#000;font-weight:600;text-decoration:none}a+a{background:#333;color:#fff}</style><main><img src="/brand/logo.png" alt=""><h1>${esc(title)}</h1><p>${esc(text)}</p>${form ? `<form method="post" action="${esc(form.action)}"><input type="hidden" name="${esc(form.field)}" value="${esc(form.value)}"><button style="margin:6px;padding:10px 18px;border:0;border-radius:999px;background:rgb(29,185,84);color:#000;font:600 16px system-ui,sans-serif">${esc(form.button)}</button></form>` : ''}${links.map(([href, label]) => `<a href="${esc(href)}">${esc(label)}</a>`).join('')}</main></html>`
		)
}

const HOME = 'https://yrb4g.com/account'

/* Native yG Music (iPhone): the same authentik login, opened by the app in
 * ASWebAuthenticationSession as /auth/login?app=<challenge>&nome=<device>.
 * Instead of a cookie the callback hands the app a one-time code on
 * ygmusic://login; POST /auth/app/token trades code + PKCE verifier for a new
 * app password labelled with the device, revocable at /account/musica like
 * any other. Codes live in memory, are single use and expire in a minute. */
const APP_CALLBACK = 'ygmusic://login'
const CODE_MS = 60_000
const codes = new Map<string, { userId: number; challenge: string; name: string; confirmed: boolean; exp: number }>()
const challengeOk = (c: unknown): c is string => typeof c === 'string' && /^[A-Za-z0-9_-]{43}$/.test(c)
const deviceName = (n: unknown) => String(n ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 24) || 'iPhone'

/** state of an app login already answered → its pending code. Safari can
 *  load the callback twice (seen on iOS 18 in ASWebAuthenticationSession):
 *  the second load would spend authentik's code again and fail, covering the
 *  confirm page, so it gets the same page back instead. */
const answered = new Map<string, string>()

/** Access removed: a login confirmed a moment before must not give a new app password. */
export function dropCodes(userId: number) {
	for (const [k, v] of codes) if (v.userId === userId) codes.delete(k)
}

function newCode(userId: number, challenge: string, name: string, confirmed: boolean, now = Date.now()): string {
	// one pending code per user: a new login replaces the old one
	for (const [k, v] of codes) if (v.exp < now || v.userId === userId) codes.delete(k)
	if (codes.size >= 1000) codes.delete(codes.keys().next().value!)
	const code = randomBytes(32).toString('base64url')
	codes.set(code, { userId, challenge, name, confirmed, exp: now + CODE_MS })
	return code
}

const confirmPage = (res: Response, name: string, code: string) =>
	page(res, 200, 'Collegare questo iPhone?', `«${name}» potrà ascoltare la musica del tuo account. Lo puoi scollegare quando vuoi da yrb4g.com/account/musica.`, [[HOME, 'Annulla']],
		{ action: '/auth/app/conferma', field: 'code', value: code, button: 'Collega' })

/** /auth/*: sulla porta pubblica, accanto al player. */
export function webAuthRouter(): Router {
	const router = Router()

	router.get('/login', async (req, res) => {
		const cfg = webSsoConfig()
		if (!cfg) {
			page(res, 503, 'Il login non è configurato', 'Mancano le credenziali del login di yrb4g.com (WEB_OIDC_*): le app sul telefono funzionano lo stesso.', [])
			return
		}
		try {
			const state = randomBytes(16).toString('base64url')
			const nonce = randomBytes(16).toString('base64url')
			const url = await authorizeUrl(cfg, redirectUri(req), state, nonce)
			const app = challengeOk(req.query.app) ? { app: req.query.app, name: deviceName(req.query.nome) } : {}
			seal(res, FLOW, { state, nonce, back: backTo(req.query.torna), exp: Date.now() + 10 * 60_000, ...app }, '/auth', secure(req))
			res.redirect(url)
		} catch {
			page(res, 503, 'Il login non risponde', 'Il servizio di accesso di yrb4g.com non risponde. Riprova fra qualche minuto: le app sul telefono funzionano lo stesso.', [['/auth/login', 'Riprova']])
		}
	})

	router.get('/callback', async (req, res) => {
		const cfg = webSsoConfig()
		const flow = sealed<{ state: string; nonce: string; back?: string; exp: number; app?: string; name?: string }>(req, FLOW)
		seal(res, FLOW, undefined, '/auth', secure(req))
		const retry = (text: string, status = 400) => page(res, status, 'Accesso non riuscito', text, [['/auth/login', 'Riprova'], [HOME, 'Torna a yrb4g.com']])
		if (!cfg) return res.redirect('/auth/login')
		// il ritorno da un login lasciato a meta' in un'altra scheda: si riparte
		if (!flow || req.query.state !== flow.state) return res.redirect('/auth/login')
		if (req.query.error) return retry(String(req.query.error_description ?? req.query.error), 403)
		const again = flow.app ? answered.get(flow.state) : undefined
		const pending = again ? codes.get(again) : undefined
		if (again && pending && pending.challenge === flow.app && !pending.confirmed && pending.exp > Date.now()) return confirmPage(res, pending.name, again)
		try {
			const claims = await exchangeCode(cfg, req, redirectUri(req), flow.nonce)
			if (!claims.groups?.includes(cfg.group))
				return page(res, 403, 'La musica non è attiva per te', 'Il tuo account yrb4g.com non ha ancora la musica. Chiedi all\'amministratore di attivarla.', [[HOME, 'Torna a yrb4g.com']])
			const user = userForIdentity(claims.email ?? '', claims.preferred_username ?? '', true)
			const picture = typeof claims.picture === 'string' && /^https:\/\/\S{1,500}$/.test(claims.picture) ? claims.picture : null
			if (user.avatar !== picture) {
				setUserAvatar(user.id, picture)
			}
			if (flow.app) {
				// Asked, never silent: any app can start this flow on a phone where
				// the yrb4g.com login is already open (see the KB).
				const name = flow.name ?? 'iPhone'
				const code = newCode(user.id, flow.app, name, false)
				for (const [k, v] of answered) if (!codes.has(v)) answered.delete(k)
				answered.set(flow.state, code)
				return confirmPage(res, name, code)
			}
			const token = createWebSession(user.id, param('webSessionDays'))
			res.append('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}; Max-Age=${Math.round(param('webSessionDays') * 86_400)}`)
			res.redirect(backTo(flow.back))
		} catch (err) {
			// not 502: Cloudflare would show its own "Bad gateway" page instead of ours
			retry(err instanceof OidcError ? err.message : 'il servizio di accesso non ha risposto', err instanceof OidcError ? 400 : 503)
		}
	})

	// the button of the page above: only a form posted from this site
	router.post('/app/conferma', (req, res) => {
		const code = String((req.body as Record<string, unknown>)?.code ?? '')
		const entry = codes.get(code)
		codes.delete(code)
		if (req.get('sec-fetch-site') !== 'same-origin' || !entry || entry.confirmed || entry.exp < Date.now())
			return page(res, 400, 'Accesso non riuscito', 'Il collegamento è scaduto: riprova dall\'app.', [[HOME, 'Torna a yrb4g.com']])
		res.redirect(`${APP_CALLBACK}?code=${newCode(entry.userId, entry.challenge, entry.name, true)}`)
	})

	router.post('/app/token', (req, res) => {
		const { code, verifier } = (req.body ?? {}) as Record<string, unknown>
		const entry = typeof code === 'string' ? codes.get(code) : undefined
		if (entry) codes.delete(code as string) // single use, right or wrong
		const proof = typeof verifier === 'string' && verifier.length >= 43 && verifier.length <= 128
			? createHash('sha256').update(verifier).digest('base64url') : ''
		if (!entry?.confirmed || entry.exp < Date.now() || proof !== entry.challenge) return void res.status(400).json({ error: 'codice' })
		// by id: a name can pass to someone else in the meantime (userForIdentity)
		const user = listUsers().find((u) => u.id === entry.userId)
		if (!user) return void res.status(400).json({ error: 'codice' })
		// logging in again on the same device replaces its password
		const label = `yG Music · ${entry.name}`
		for (const row of listAppPasswords(user.id)) if (row.label === label) deleteAppPassword(row.id, user.id)
		const { password } = createAppPassword(user.id, label)
		res.set('Cache-Control', 'no-store').json({ username: user.username, password })
	})

	// Solo la sessione del player: quella di yrb4g.com resta aperta. "Esci" da
	// qui non deve portare a una pagina di authentik.
	router.get('/logout', (req, res) => {
		const token = cookies(req)[COOKIE]
		if (token) deleteWebSession(token)
		res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}; Max-Age=0`)
		page(res, 200, 'Sei uscito dalla musica', 'Il tuo account yrb4g.com resta aperto.', [['/auth/login?torna=%2Fapp%2F', 'Rientra'], [HOME, 'Torna a yrb4g.com']])
	})

	return router
}
