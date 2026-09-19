import { Router, type NextFunction, type Request, type Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import {
	createAppPassword,
	deleteAppPassword,
	getUserByEmail,
	listAppPasswords,
	type User
} from './db.ts'

/* API interna per il portale yG (yrb4g.com): l'utente gestisce le proprie
 * credenziali per-dispositivo da li', non da qui.
 *
 * PERCHE' NON L'API DI /admin CHE C'E' GIA'. Quella custodisce gli ARL di
 * Deezer e le password di tutti: darla al portale vorrebbe dire che una falla
 * nel portale e' una falla qui dentro. Questo router fa tre cose — elenca,
 * crea, revoca, per UNA email alla volta — e nient'altro.
 *
 * DI CHI SI FIDA E PERCHE'. Il portale ha gia' autenticato l'utente con OIDC
 * e ci dice quale email sta chiedendo: e' lui la parte autenticata, con un
 * token dedicato. Ruscello non puo' verificare l'identita' per conto suo —
 * non parla OIDC e non ha un browser da mandare all'IdP. Senza il token in
 * ambiente il router non viene montato affatto: chiuso per default.
 *
 * E' raggiungibile solo dalla porta di amministrazione (4534), che sta su un
 * indirizzo privato. L'API Subsonic pubblica non lo espone.
 */

function tokenValido(atteso: string, header: string | undefined): boolean {
	const [schema, dato] = (header ?? '').split(' ')
	if (schema !== 'Bearer' || !dato) return false
	const a = Buffer.from(dato)
	const b = Buffer.from(atteso)
	// timingSafeEqual pretende la stessa lunghezza, e la lunghezza di un
	// token non e' un segreto: si confronta solo quando combacia.
	return a.length === b.length && timingSafeEqual(a, b)
}

/** L'utente musica dietro un'identita' SSO. Nessuna creazione automatica: se
 *  l'email non combacia con nessuno deve fallire a voce alta, non fabbricare
 *  un secondo account con la libreria vuota accanto a quello vero. */
function utente(req: Request): User {
	const email = String(req.query.email ?? (req.body as Record<string, unknown>)?.email ?? '').trim()
	if (!email) throw new Error('email mancante')
	const u = getUserByEmail(email)
	if (!u) throw new Error('nessun utente musica per questa email')
	return u
}

export function portaleRouter(token = process.env.YG_PORTAL_TOKEN): Router | undefined {
	if (!token || token.length < 32) return undefined
	const router = Router()

	router.use((req: Request, res: Response, next: NextFunction) => {
		if (!tokenValido(token, req.headers.authorization)) {
			res.status(401).json({ error: 'token non valido' })
			return
		}
		next()
	})

	const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
		try {
			fn(req, res)
		} catch (err) {
			res.status(404).json({ error: (err as Error).message })
		}
	}

	router.get(
		'/app-passwords',
		wrap((req, res) => {
			const u = utente(req)
			res.json({
				username: u.username,
				// Mai la password: esiste in chiaro solo nella risposta alla
				// creazione, e il portale la mostra una volta sola.
				app_passwords: listAppPasswords(u.id).map((c) => ({
					id: c.id,
					label: c.label,
					created_at: c.created_at,
					last_used_at: c.last_used_at
				}))
			})
		})
	)

	router.post(
		'/app-passwords',
		wrap((req, res) => {
			const u = utente(req)
			const label =
				String((req.body as Record<string, unknown>)?.label ?? '')
					.trim()
					.slice(0, 40) || 'Dispositivo'
			res.status(201).json({ ...createAppPassword(u.id, label), label })
		})
	)

	router.delete(
		'/app-passwords/:id',
		wrap((req, res) => {
			const u = utente(req)
			// L'id da solo non basta: senza il controllo sul proprietario, un
			// bug nel portale revocherebbe le credenziali di qualcun altro.
			const tolta = deleteAppPassword(Number(req.params.id), u.id)
			res.status(tolta ? 200 : 404).json({ ok: tolta })
		})
	)

	return router
}
