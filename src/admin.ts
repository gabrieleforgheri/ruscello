import { deezerTraffic, exitStatus } from './uscita.ts'
import { downloadReport } from './download.ts'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { readFileSync } from 'node:fs'
import {
	addAccount,
	allSettings,
	getAccount,
	getSetting,
	markNotice,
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
	listAppPasswords
} from './db.ts'
import { DEFAULT_SETTINGS, PARAMS, SECTIONS, invalid } from './params.ts'
import { checkArl, poolStatus, reloadPool } from './deezer.ts'
import { requireAdmin } from './oidc.ts'
import * as cache from './cache.ts'
import * as stats from './stats.ts'
import * as connect from './connect.ts'
import * as jam from './jam.ts'
import * as listens from './listens.ts'
import { entityCount } from './catalog.ts'
import { addedMail, send, trialEnd } from './avvisi.ts'
import { local } from './stats.ts'

const wrap =
	(fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) =>
		Promise.resolve(fn(req, res)).catch((err: Error) => res.status(400).json({ error: err.message }))

/** Il commit in esecuzione: `git archive` lo scrive in version.txt (vedi
 *  .gitattributes). In un checkout resta il segnaposto, cioe' sviluppo. */
const VERSION = (() => {
	const raw = readFileSync(new URL('./version.txt', import.meta.url), 'utf8').trim()
	return raw.startsWith('$Format') ? 'sviluppo' : raw
})()

/** Una chiamata verso l'esterno, con tempo di risposta e tetto di 5 secondi. */
async function probe(url: string, ok: (res: globalThis.Response, body: string) => boolean) {
	const start = Date.now()
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'ruscello' } })
		const body = await res.text()
		return { ok: ok(res, body), ms: Date.now() - start, code: res.status }
	} catch (err) {
		return { ok: false, ms: Date.now() - start, error: (err as Error).message }
	}
}

// Lo stato si guarda da una pagina che si aggiorna da sola: senza memoria
// ogni scheda aperta farebbe due chiamate in uscita ogni 10 secondi.
let checked: { at: number; deezer: Awaited<ReturnType<typeof probe>>; public?: Awaited<ReturnType<typeof probe>> } | undefined
async function outside() {
	if (checked && Date.now() - checked.at < 60_000) return checked
	const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '')
	const [deezer, pub] = await Promise.all([
		probe('https://api.deezer.com/infos', (res, body) => res.ok && body.startsWith('{') && !body.includes('"error"')),
		// senza credenziali risponde con un errore Subsonic: basta che risponda lui
		publicUrl ? probe(`${publicUrl}/rest/ping?f=json`, (res, body) => res.ok && body.includes('subsonic-response')) : undefined
	])
	checked = { at: Date.now(), deezer, public: pub }
	return checked
}

export function adminRouter(): Router {
	const router = Router()
	router.use(requireAdmin)

	router.get('/api/me', (_req, res) => {
		const { name, email, via } = res.locals.admin
		// relativo alla pagina: /admin/ dalla mesh, /ruscello/ dal sito, che
		// intercetta "esci" e chiude la sua sessione
		const logout = via === 'sso' || via === 'password' ? 'auth/logout' : via === 'portale' ? 'esci' : undefined
		res.json({ name, email, via, logout })
	})

	router.get('/api/state', (_req, res) => {
		res.json({
			settings: allSettings(),
			defaults: DEFAULT_SETTINGS,
			params: PARAMS,
			sections: SECTIONS,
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

	router.get(
		'/api/status',
		wrap(async (_req, res) => {
			const accounts = poolStatus(listAccounts())
			const [out, exit] = await Promise.all([outside(), exitStatus()])
			res.json({
				version: VERSION,
				uptime: Math.round(process.uptime()),
				accounts: { total: accounts.filter((a) => a.enabled).length, live: accounts.filter((a) => a.live).length },
				deezer: { ...out.deezer, via: exit.via },
				vpn: exit.vpn ?? null,
				traffic: deezerTraffic(),
				downloads: downloadReport(),
				catalog: { entries: entityCount(), pruned: JSON.parse(getSetting('entitiesPruned') || 'null') },
				public: out.public ? { url: process.env.PUBLIC_URL, ...out.public } : null,
				checkedAt: out.at
			})
		})
	)

	router.put(
		'/api/settings',
		wrap(async (req, res) => {
			const body = Object.entries((req.body ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v).trim()] as const)
			// tutto o niente: un valore sbagliato non ne salva meta'
			const errors = body.map(([k, v]) => invalid(k, v)).filter(Boolean)
			if (errors.length) return void res.status(400).json({ error: errors.join('; ') })
			for (const [key, value] of body) setSetting(key, value)
			await reloadPool()
			res.json({ settings: allSettings() })
		})
	)

	router.post(
		'/api/accounts',
		wrap(async (req, res) => {
			const { name, arl, trialStart, trialMonths } = req.body as { name?: string; arl?: string; trialStart?: string; trialMonths?: string | number }
			if (!arl) throw new Error('ARL mancante')
			// la prova: una data vera, non nel futuro, e da 1 a 3 mesi; "0" o niente = non e' una prova
			const months = Number(trialMonths) || 0
			const today = local(Date.now()).day
			const start = months ? String(trialStart ?? '').trim() : ''
			if (months && !(months >= 1 && months <= 3)) throw new Error('Durata della prova: da 1 a 3 mesi')
			if (months && !(/^\d{4}-\d{2}-\d{2}$/.test(start) && trialEnd(start, 0) === start && start <= today))
				throw new Error('Data d\'inizio della prova non valida')
			const info = await checkArl(arl.trim()) // meglio scoprire subito un ARL scaduto
			const { name: addedBy, email } = res.locals.admin as { name: string; email?: string }
			const id = addAccount(name?.trim() || `Deezer ${info.country ?? ''}`.trim(), arl.trim(), {
				trialStart: start || null,
				trialMonths: months || null,
				addedBy,
				addedEmail: email ?? null
			})
			await reloadPool()
			// la mail non ferma l'aggiunta: l'account c'e' comunque, si dice solo se non e' partita
			const mail: { to?: string[]; error?: string } = {}
			if (getSetting('noticeOnAdd') === 'si')
				try {
					const account = getAccount(id)!
					mail.to = await send(account, addedMail(account, today))
					markNotice(id, 'aggiunto')
				} catch (err) {
					mail.error = (err as Error).message
				}
			res.json({ ok: true, account: info, mail })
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
			const id = Number(req.params.id)
			deleteUser(id)
			jam.disconnect(id)
			connect.disconnect(id)
			listens.forget(id)
			res.json({ ok: true })
		})
	)

	/* ---------- ascolti: solo lettura ---------- */

	// un periodo che non si capisce vale 30 giorni
	const range = (req: Request) => stats.period(String(req.query.range ?? '30d')) ?? stats.period('30d')!

	router.get('/api/stats/live', (_req, res) => {
		res.json({ now: Date.now(), playing: listens.nowPlaying(), users: stats.summary() })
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
