import { createHash, randomBytes } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { authorizeUrl, cookies, exchangeCode, OidcError, oidcConfig, origin, seal, sealed } from './oidc.ts'
import { createWebSession, deleteWebSession, param, webSessionUser, type User } from './db.ts'
import { userForIdentity } from './portale.ts'

/* Il player nel browser (music.yrb4g.com) si apre col login di yrb4g.com,
 * senza password per le app.
 *
 * COME, SENZA TOCCARE FEISHIN. Feishin parla solo Subsonic: a ogni chiamata
 * manda u= e t+s=, e non sa niente di OIDC. Quindi:
 *   1. /auth/login e /auth/callback fanno il code flow con authentik
 *      (application `musica-web`, blueprint 200 nel repo yG) e aprono una
 *      sessione qui, in `web_sessions`, con un cookie HttpOnly;
 *   2. la pagina del player, prima che Feishin parta, gli scrive in
 *      localStorage un server gia' "collegato" (playerLogin), con una
 *      credenziale finta;
 *   3. le chiamate a /rest dallo stesso sito portano il cookie, e auth.ts
 *      riconosce la sessione (sessionUser) prima di guardare u e t+s.
 * Le app del telefono non hanno il cookie e restano sulle password per le app.
 *
 * CHI ENTRA: il gruppo svc-musica, ricontrollato qui sul claim `groups`.
 * L'application su authentik NON ha una policy sul gruppo, di proposito: chi
 * non e' nel gruppo vedrebbe la pagina di errore di authentik, e un utente
 * normale non deve mai vedere pagine di authentik tranne il login. Lo
 * fermiamo qui, con una pagina nostra.
 *
 * EMERGENZA: se authentik e' giu', il player nel browser non si apre (le app
 * si'). Si tolgono le WEB_OIDC_* dal .env e si riavvia: torna il modulo di
 * Feishin con nome utente e password per le app. */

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

/** Lo script che precede Feishin nella pagina. Scrive in localStorage il
 *  server "collegato" come lo scrive il modulo di login di Feishin
 *  (store_authentication, zustand, versione 2); la credenziale e' finta,
 *  perche' vale il cookie. Lo fa solo per una sessione nuova: il marcatore e'
 *  un'impronta del token, non il token, che resta HttpOnly.
 *  Se poi compare il modulo di login, qualcuno ha premuto "Esci" in Feishin
 *  (o la sessione e' finita): si chiude anche la nostra, invece di mostrare
 *  un modulo che chiede la password per le app. */
export function playerLogin(user: Pick<User, 'username' | 'is_admin'>, token: string, serverName: string): string {
	const mark = createHash('sha256').update(token).digest('hex').slice(0, 16)
	const data = JSON.stringify({ u: user.username, admin: user.is_admin === 1, name: serverName, mark }).replace(/</g, '\\u003c')
	return `<script>(()=>{const d=${data},k='store_authentication';let s;try{s=JSON.parse(localStorage.getItem(k))}catch{}if(localStorage.getItem('ruscello-sso')!==d.mark){const id=s?.state?.currentServer?.id||'ruscello',srv={id,name:d.name,type:'subsonic',url:location.origin,username:d.u,userId:d.u,isAdmin:d.admin,credential:'u='+encodeURIComponent(d.u)+'&s=sso&t=sso'};localStorage.setItem(k,JSON.stringify({state:{...(s?.state||{}),serverList:{[id]:srv},currentServer:srv},version:2}));localStorage.setItem('ruscello-sso',d.mark)}new MutationObserver((_,o)=>{if(document.querySelector('input[type=password]')){o.disconnect();location.href='/auth/logout'}}).observe(document.documentElement,{childList:true,subtree:true})})()</script>`
}

const redirectUri = (req: Request) => `${origin(req)}/auth/callback`

/** Dove tornare dopo il login: solo le pagine della web app (app.ts). Un
 *  indirizzo qualsiasi farebbe del login un rimando verso altri siti
 *  ("//altro.sito" e' un indirizzo assoluto per il browser). */
export function backTo(path: unknown): string {
	return typeof path === 'string' && /^\/app\/[^\\]*$/.test(path) && !path.startsWith('/app//') ? path : '/'
}
const secure = (req: Request) => origin(req).startsWith('https:')

/** Una pagina piccola e nostra, per i due casi in cui non si apre il player. */
function page(res: Response, status: number, title: string, text: string, links: [string, string][]) {
	const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
	res
		.status(status)
		.type('html')
		.set('Cache-Control', 'no-store')
		.send(
			`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="icon" href="/brand/favicon.ico"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font:16px/1.5 system-ui,sans-serif}main{max-width:420px;padding:24px;text-align:center}img{width:72px}h1{font-size:22px}p{color:#bbb}a{display:inline-block;margin:6px;padding:10px 18px;border-radius:999px;background:rgb(29,185,84);color:#000;font-weight:600;text-decoration:none}a+a{background:#333;color:#fff}</style><main><img src="/brand/logo.png" alt=""><h1>${esc(title)}</h1><p>${esc(text)}</p>${links.map(([href, label]) => `<a href="${esc(href)}">${esc(label)}</a>`).join('')}</main></html>`
		)
}

const HOME = 'https://yrb4g.com/account'

/** /auth/*: sulla porta pubblica, accanto al player. */
export function webAuthRouter(): Router {
	const router = Router()

	router.get('/login', async (req, res) => {
		const cfg = webSsoConfig()
		if (!cfg) {
			res.redirect('/')
			return
		}
		try {
			const state = randomBytes(16).toString('base64url')
			const nonce = randomBytes(16).toString('base64url')
			const url = await authorizeUrl(cfg, redirectUri(req), state, nonce)
			seal(res, FLOW, { state, nonce, back: backTo(req.query.torna), exp: Date.now() + 10 * 60_000 }, '/auth', secure(req))
			res.redirect(url)
		} catch {
			page(res, 503, 'Il login non risponde', 'Il servizio di accesso di yrb4g.com non risponde. Riprova fra qualche minuto: le app sul telefono funzionano lo stesso.', [['/auth/login', 'Riprova']])
		}
	})

	router.get('/callback', async (req, res) => {
		const cfg = webSsoConfig()
		const flow = sealed<{ state: string; nonce: string; back?: string; exp: number }>(req, FLOW)
		seal(res, FLOW, undefined, '/auth', secure(req))
		const retry = (text: string, status = 400) => page(res, status, 'Accesso non riuscito', text, [['/auth/login', 'Riprova'], [HOME, 'Torna a yrb4g.com']])
		if (!cfg) return res.redirect('/')
		// il ritorno da un login lasciato a meta' in un'altra scheda: si riparte
		if (!flow || req.query.state !== flow.state) return res.redirect('/auth/login')
		if (req.query.error) return retry(String(req.query.error_description ?? req.query.error), 403)
		try {
			const claims = await exchangeCode(cfg, req, redirectUri(req), flow.nonce)
			if (!claims.groups?.includes(cfg.group))
				return page(res, 403, 'La musica non è attiva per te', 'Il tuo account yrb4g.com non ha ancora la musica. Chiedi all\'amministratore di attivarla.', [[HOME, 'Torna a yrb4g.com']])
			const user = userForIdentity(claims.email ?? '', claims.preferred_username ?? '')
			const token = createWebSession(user.id, param('webSessionDays'))
			res.append('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}; Max-Age=${Math.round(param('webSessionDays') * 86_400)}`)
			res.redirect(backTo(flow.back))
		} catch (err) {
			retry(err instanceof OidcError ? err.message : 'il servizio di accesso non ha risposto', err instanceof OidcError ? 400 : 502)
		}
	})

	// Solo la sessione del player: quella di yrb4g.com resta aperta. "Esci" da
	// qui non deve portare a una pagina di authentik.
	router.get('/logout', (req, res) => {
		const token = cookies(req)[COOKIE]
		if (token) deleteWebSession(token)
		res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}; Max-Age=0`)
		page(res, 200, 'Sei uscito dalla musica', 'Il tuo account yrb4g.com resta aperto.', [['/auth/login', 'Rientra'], [HOME, 'Torna a yrb4g.com']])
	})

	return router
}
