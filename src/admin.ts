import { Router, type NextFunction, type Request, type Response } from 'express'
import {
	addAccount,
	allSettings,
	createUser,
	deleteAccount,
	deleteUser,
	getUser,
	listAccounts,
	listUsers,
	setAccountEnabled,
	setSetting,
	setUserEmail,
	setUserPassword,
	userPassword,
	listAppPasswords,
	DEFAULT_SETTINGS
} from './db.ts'
import { checkArl, poolStatus, reloadPool } from './deezer.ts'
import * as cache from './cache.ts'
import * as stats from './stats.ts'
import { nowPlaying } from './listens.ts'

/** Autenticazione dell'area admin: HTTP Basic sugli utenti con flag admin.
 *  Nessuna sessione da gestire, ci pensa il browser. */
function requireAdmin(req: Request, res: Response, next: NextFunction) {
	const header = req.headers.authorization ?? ''
	const [scheme, encoded] = header.split(' ')
	if (scheme === 'Basic' && encoded) {
		const [username, ...rest] = Buffer.from(encoded, 'base64').toString('utf8').split(':')
		const user = username ? getUser(username) : undefined
		if (user && user.is_admin === 1 && userPassword(user) === rest.join(':')) {
			req.user = user
			next()
			return
		}
	}
	res.setHeader('WWW-Authenticate', 'Basic realm="Ruscello"')
	res.status(401).json({ error: 'Credenziali amministratore richieste' })
}

const wrap =
	(fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) =>
		Promise.resolve(fn(req, res)).catch((err: Error) => res.status(400).json({ error: err.message }))

export function adminRouter(): Router {
	const router = Router()
	router.use(requireAdmin)

	router.get('/api/state', (_req, res) => {
		res.json({
			settings: allSettings(),
			defaults: DEFAULT_SETTINGS,
			accounts: poolStatus(listAccounts()),
			users: listUsers().map((u) => ({
				id: u.id,
				username: u.username,
				is_admin: u.is_admin,
				// L'email e' il collegamento con l'identita' SSO, e il numero
				// di credenziali dice se quell'utente si e' gia' spostato sui
				// dispositivi o va ancora ri-appaiato.
				email: u.email ?? null,
				app_passwords: listAppPasswords(u.id).length
			})),
			cache: cache.stats()
		})
	})

	router.put(
		'/api/settings',
		wrap(async (req, res) => {
			for (const [key, value] of Object.entries(req.body as Record<string, string>))
				setSetting(key, String(value))
			await reloadPool()
			res.json({ settings: allSettings() })
		})
	)

	router.post(
		'/api/accounts',
		wrap(async (req, res) => {
			const { name, arl } = req.body as { name?: string; arl?: string }
			if (!arl) throw new Error('ARL mancante')
			const info = await checkArl(arl.trim()) // meglio scoprire subito un ARL scaduto
			addAccount(name?.trim() || `Deezer ${info.country ?? ''}`.trim(), arl.trim())
			await reloadPool()
			res.json({ ok: true, account: info })
		})
	)

	router.post(
		'/api/accounts/:id/enabled',
		wrap(async (req, res) => {
			setAccountEnabled(Number(req.params.id), !!(req.body as { enabled?: boolean }).enabled)
			await reloadPool()
			res.json({ ok: true })
		})
	)

	router.delete(
		'/api/accounts/:id',
		wrap(async (req, res) => {
			deleteAccount(Number(req.params.id))
			await reloadPool()
			res.json({ ok: true })
		})
	)

	router.post(
		'/api/accounts/check',
		wrap(async (_req, res) => {
			await reloadPool()
			res.json({ accounts: poolStatus(listAccounts()) })
		})
	)

	router.post(
		'/api/users',
		wrap((req, res) => {
			const { username, password, isAdmin } = req.body as {
				username?: string
				password?: string
				isAdmin?: boolean
			}
			if (!username || !password) throw new Error('Utente e password sono obbligatori')
			if (getUser(username)) throw new Error('Utente gia esistente')
			createUser(username, password, !!isAdmin)
			res.json({ ok: true })
		})
	)

	router.put(
		'/api/users/:id/password',
		wrap((req, res) => {
			const { password } = req.body as { password?: string }
			if (!password) throw new Error('Password mancante')
			setUserPassword(Number(req.params.id), password)
			res.json({ ok: true })
		})
	)

	// Il ponte con l'SSO: authentik verifica l'email, il portale la asserisce,
	// qui si dice a quale utente musica appartiene. Vuota = scollegato.
	router.put(
		'/api/users/:id/email',
		wrap((req, res) => {
			const email = String((req.body as { email?: string }).email ?? '').trim().toLowerCase()
			setUserEmail(Number(req.params.id), email || null)
			res.json({ ok: true })
		})
	)

	router.delete(
		'/api/users/:id',
		wrap((req, res) => {
			if (listUsers().length <= 1) throw new Error('Non puoi eliminare l ultimo utente')
			deleteUser(Number(req.params.id))
			res.json({ ok: true })
		})
	)

	/* ---------- ascolti: solo lettura ---------- */

	const range = (req: Request): stats.Range => {
		const r = String(req.query.range ?? '30d')
		return r in stats.RANGES ? (r as stats.Range) : '30d'
	}

	router.get('/api/stats/live', (_req, res) => {
		res.json({ now: Date.now(), playing: nowPlaying(), users: stats.summary() })
	})

	router.get('/api/stats/server', (req, res) => {
		res.json(stats.report(undefined, range(req)))
	})

	router.get(
		'/api/stats/user/:id',
		wrap((req, res) => {
			const user = listUsers().find((u) => u.id === Number(req.params.id))
			if (!user) throw new Error('Utente inesistente')
			res.json({ user: { id: user.id, username: user.username }, ...stats.report(user.id, range(req)) })
		})
	)

	for (const kind of ['artist', 'album'] as const)
		router.get(`/api/stats/${kind}/:id`, (req, res) => {
			res.json(stats.entity(kind, String(req.params.id), range(req)))
		})

	router.get(
		'/api/stats/export/:id.:format',
		wrap((req, res) => {
			const user = listUsers().find((u) => u.id === Number(req.params.id))
			if (!user) throw new Error('Utente inesistente')
			const rows = stats.exportRows(user.id)
			const name = `ascolti-${user.username}-${new Date().toISOString().slice(0, 10)}`
			if (req.params.format === 'csv') {
				res.type('text/csv').attachment(`${name}.csv`).send(stats.toCsv(rows))
			} else {
				res.attachment(`${name}.json`).json(rows)
			}
		})
	)

	router.delete(
		'/api/cache',
		wrap((_req, res) => {
			cache.clear()
			res.json({ cache: cache.stats() })
		})
	)

	return router
}
