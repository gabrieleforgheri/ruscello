import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { decrypt, encrypt } from './secrets.ts'
import { getUser, param, userPassword } from './db.ts'

/** Accesso all'admin con authentik (OIDC, code flow), al posto della finestra
 *  HTTP Basic del browser.
 *
 *  Scritto a mano e senza librerie: il token arriva direttamente dall'endpoint
 *  di authentik su TLS, e in quel caso OpenID Connect Core (3.1.3.7) permette
 *  di fidarsi del canale al posto della firma dell'id_token. La sessione e' un
 *  cookie cifrato e autenticato (AES-GCM) con la stessa chiave che protegge
 *  ARL e password: chi lo altera non lo decifra.
 *
 *  La porta e' il gruppo authentik (OIDC_GROUP): lo impone gia' la policy
 *  dell'application, e qui lo si ricontrolla sul claim `groups`.
 *
 *  Emergenza: con OIDC configurato, HTTP Basic vale ancora ma solo da
 *  loopback (`docker exec ruscello wget ...` dalla VPS). Se authentik e' giu'
 *  e serve il browser, si tolgono le OIDC_* dal .env e si riavvia: senza OIDC
 *  l'admin torna a Basic come prima.
 *
 *  Dal sito (yrb4g.com/ruscello): il sito ha gia' autenticato l'utente e
 *  controllato il gruppo, e inoltra le richieste presentando YG_ADMIN_TOKEN.
 *  E' un token suo, diverso da YG_PORTAL_TOKEN: chi ha quello puo' gestire
 *  app password, non leggere gli ARL. */

const COOKIE = 'ruscello_admin'
const FLOW = 'ruscello_oidc'

const config = () => {
	const issuer = process.env.OIDC_ISSUER?.replace(/\/*$/, '/')
	const clientId = process.env.OIDC_CLIENT_ID
	const clientSecret = process.env.OIDC_CLIENT_SECRET
	if (!issuer || !clientId || !clientSecret) return undefined
	return { issuer, clientId, clientSecret, group: process.env.OIDC_GROUP || 'svc-ruscello-admin' }
}
export const oidcEnabled = () => !!config()

type Discovery = { authorization_endpoint: string; token_endpoint: string; end_session_endpoint?: string; issuer: string }
let discovery: Promise<Discovery> | undefined
function discover(issuer: string): Promise<Discovery> {
	discovery ??= fetch(`${issuer}.well-known/openid-configuration`, { signal: AbortSignal.timeout(5000) })
		.then((r) => {
			if (!r.ok) throw new Error(`discovery ${r.status}`)
			return r.json() as Promise<Discovery>
		})
		.catch((err) => {
			discovery = undefined // si riprova alla prossima, authentik puo' tornare
			throw err
		})
	return discovery
}

export type Session = { sub: string; name: string; email?: string; exp: number; via: 'sso' | 'basic' | 'portale' }

function cookies(req: Request): Record<string, string> {
	const out: Record<string, string> = {}
	for (const part of (req.headers.cookie ?? '').split(';')) {
		const i = part.indexOf('=')
		if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
	}
	return out
}

function sealed<T extends { exp: number }>(req: Request, name: string): T | undefined {
	const raw = cookies(req)[name]
	if (!raw) return undefined
	try {
		const value = JSON.parse(decrypt(raw)) as T
		return value.exp > Date.now() ? value : undefined
	} catch {
		return undefined
	}
}

function seal<T extends { exp: number }>(res: Response, name: string, value: T | undefined) {
	// Niente Secure: l'admin e' su http dentro la mesh WireGuard, che cifra
	// gia' il trasporto. Lax lascia passare il ritorno da authentik, che e' una
	// navigazione GET, e ferma le POST da altri siti.
	const base = `${name}=; Path=/admin; HttpOnly; SameSite=Lax`
	if (!value) res.append('Set-Cookie', `${base}; Max-Age=0`)
	else
		res.append(
			'Set-Cookie',
			`${name}=${encodeURIComponent(encrypt(JSON.stringify(value)))}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=${Math.round((value.exp - Date.now()) / 1000)}`
		)
}

const redirectUri = (req: Request) => {
	const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol
	return `${proto}://${req.get('host')}/admin/auth/callback`
}

/** Solo percorsi dell'admin: un `next` verso un altro sito sarebbe un open redirect. */
const safeNext = (next: unknown) =>
	typeof next === 'string' && next.startsWith('/admin/') && !next.includes('\\') ? next : '/admin/'

const isLoopback = (req: Request) => /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? '')

function basicUser(req: Request) {
	const [scheme, encoded] = (req.headers.authorization ?? '').split(' ')
	if (scheme !== 'Basic' || !encoded) return undefined
	const [username, ...rest] = Buffer.from(encoded, 'base64').toString('utf8').split(':')
	const user = username ? getUser(username) : undefined
	return user && user.is_admin === 1 && userPassword(user) === rest.join(':') ? user : undefined
}

/** Il sito, se presenta il suo token. Corto o uguale a quello del portale:
 *  spento, perche' sarebbe una configurazione sbagliata e non un accesso. */
function fromSite(req: Request) {
	const expected = process.env.YG_ADMIN_TOKEN ?? ''
	if (expected.length < 32 || expected === process.env.YG_PORTAL_TOKEN) return false
	const a = Buffer.from(req.get('x-yg-admin-token') ?? '')
	const b = Buffer.from(expected)
	return a.length === b.length && timingSafeEqual(a, b)
}

/** Chi sta usando l'admin, o niente. */
export function currentAdmin(req: Request): Session | undefined {
	const session = sealed<Session>(req, COOKIE)
	if (session) return session
	if (fromSite(req)) {
		// chi e' lo dice il sito, che l'ha autenticato: serve solo a mostrarlo
		let name = 'yrb4g.com'
		try {
			name = decodeURIComponent(req.get('x-yg-utente') ?? '').slice(0, 100) || name
		} catch {}
		return { sub: `portale:${name}`, name, exp: Date.now() + 60_000, via: 'portale' }
	}
	if (!oidcEnabled() || isLoopback(req)) {
		const user = basicUser(req)
		if (user) return { sub: `local:${user.id}`, name: user.username, exp: Date.now() + 60_000, via: 'basic' }
	}
	return undefined
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
	const who = currentAdmin(req)
	if (who) {
		res.locals.admin = who
		next()
		return
	}
	if (!oidcEnabled()) {
		res.setHeader('WWW-Authenticate', 'Basic realm="Ruscello"')
		res.status(401).json({ error: 'Credenziali amministratore richieste' })
		return
	}
	// Una pagina va al login; una chiamata API riceve 401 senza
	// WWW-Authenticate, cosi' il browser non apre la sua finestra.
	// (Non dall'Accept: fetch manda */*, e sembrerebbe una pagina.)
	if (req.method === 'GET' && !req.path.startsWith('/api/')) {
		res.redirect(`/admin/auth/login?next=${encodeURIComponent(req.originalUrl)}`)
		return
	}
	res.status(401).json({ error: 'Sessione scaduta', login: '/admin/auth/login' })
}

/** /admin/auth/*: fuori da requireAdmin, e' da qui che si entra. */
export function authRouter(): Router {
	const router = Router()

	router.get('/login', async (req, res) => {
		const cfg = config()
		if (!cfg) {
			res.redirect('/admin/')
			return
		}
		try {
			const d = await discover(cfg.issuer)
			const state = randomBytes(16).toString('base64url')
			const nonce = randomBytes(16).toString('base64url')
			seal(res, FLOW, { state, nonce, next: safeNext(req.query.next), exp: Date.now() + 10 * 60_000 })
			const url = new URL(d.authorization_endpoint)
			url.search = new URLSearchParams({
				response_type: 'code',
				client_id: cfg.clientId,
				redirect_uri: redirectUri(req),
				scope: 'openid profile email',
				state,
				nonce
			}).toString()
			res.redirect(url.toString())
		} catch (err) {
			res.status(503).type('text/plain').send(`authentik non risponde (${(err as Error).message}). Vedi src/oidc.ts per l'accesso di emergenza.`)
		}
	})

	router.get('/callback', async (req, res) => {
		const cfg = config()
		const flow = sealed<{ state: string; nonce: string; next: string; exp: number }>(req, FLOW)
		seal(res, FLOW, undefined)
		const fail = (why: string, status = 400) => res.status(status).type('text/plain').send(`Accesso non riuscito: ${why}. Riprova da /admin/.`)
		if (!cfg) return fail('OIDC non configurato')
		if (req.query.error) return fail(String(req.query.error_description ?? req.query.error), 403)
		if (!flow || req.query.state !== flow.state) return fail('stato scaduto o non valido')
		try {
			const d = await discover(cfg.issuer)
			const token = await fetch(d.token_endpoint, {
				method: 'POST',
				signal: AbortSignal.timeout(8000),
				headers: {
					'content-type': 'application/x-www-form-urlencoded',
					authorization: `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString('base64')}`
				},
				body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code ?? ''), redirect_uri: redirectUri(req) })
			})
			const body = (await token.json()) as { id_token?: string; error?: string }
			if (!token.ok || !body.id_token) return fail(body.error ?? `token ${token.status}`, 502)
			const claims = JSON.parse(Buffer.from(body.id_token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
				iss: string
				aud: string | string[]
				exp: number
				nonce?: string
				sub: string
				name?: string
				preferred_username?: string
				email?: string
				groups?: string[]
			}
			const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
			if (claims.iss !== d.issuer || !aud.includes(cfg.clientId)) return fail('token di un altro emittente')
			if (claims.exp * 1000 < Date.now() || claims.nonce !== flow.nonce) return fail('token scaduto o riusato')
			if (!claims.groups?.includes(cfg.group)) return fail(`non fai parte del gruppo ${cfg.group}`, 403)
			seal(res, COOKIE, {
				sub: claims.sub,
				name: claims.name || claims.preferred_username || claims.email || claims.sub,
				email: claims.email,
				exp: Date.now() + param('adminSessionHours') * 3_600_000,
				via: 'sso'
			} satisfies Session)
			res.redirect(flow.next)
		} catch (err) {
			fail((err as Error).message, 502)
		}
	})

	router.get('/logout', async (req, res) => {
		seal(res, COOKIE, undefined)
		const cfg = config()
		const end = cfg ? await discover(cfg.issuer).then((d) => d.end_session_endpoint).catch(() => undefined) : undefined
		res.redirect(end ?? '/admin/')
	})

	return router
}

export const _test = { safeNext }
