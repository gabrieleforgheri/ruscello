import { createHash } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import {
	appPasswordPlain,
	getUser,
	listAppPasswords,
	touchAppPassword,
	type AppPassword,
	type User
} from '../db.ts'
import { ERR, SubsonicError, sendError } from './response.ts'
import { sessionUser } from '../sso.ts'

declare global {
	// eslint-disable-next-line @typescript-eslint/no-namespace
	namespace Express {
		interface Request {
			user?: User
			/** L'etichetta della app password usata: dice da quale dispositivo. */
			device?: string
		}
	}
}

/** Subsonic manda o la password in chiaro/hex (p=), o token+salt
 *  (t=md5(password+salt), s=). Entrambi richiedono la password recuperabile. */
function passwordFromQuery(raw: string): string {
	if (raw.startsWith('enc:')) return Buffer.from(raw.slice(4), 'hex').toString('utf8')
	return raw
}

/** Vera se questa credenziale soddisfa la richiesta, in una delle due forme
 *  del protocollo. Nessuna scorciatoia su t+s: e' la forma che usano quasi
 *  tutti i client, perche' evita di mandare la password a ogni chiamata. */
function matches(candidata: string, q: Record<string, string | undefined>): boolean {
	if (q.t && q.s) {
		return createHash('md5').update(candidata + q.s).digest('hex').toLowerCase() === q.t.toLowerCase()
	}
	if (q.p) return passwordFromQuery(q.p) === candidata
	throw new SubsonicError(ERR.MISSING_PARAM, 'Credenziali mancanti (p oppure t+s)')
}

export function authenticate(req: Request): User {
	// Il player nel browser, entrato col login di yrb4g.com (sso.ts): vale il
	// cookie, e u/t/s sono finti.
	const web = sessionUser(req)
	if (web) {
		req.device = 'Browser'
		return web
	}
	const q = req.query as Record<string, string | undefined>
	const username = q.u
	if (!username) throw new SubsonicError(ERR.MISSING_PARAM, 'Parametro mancante: u')
	const user = getUser(username)
	const wrong = new SubsonicError(ERR.WRONG_CREDENTIALS, 'Utente o password errati')
	if (!user) throw wrong

	// Non la password dell'utente: quella entra solo in /admin. Qui valgono le
	// credenziali per-dispositivo, che si revocano una per una senza toccare
	// gli altri dispositivi ne' l'accesso all'amministrazione.
	let usata: AppPassword | undefined
	for (const riga of listAppPasswords(user.id)) {
		if (matches(appPasswordPlain(riga), q)) {
			usata = riga
			break
		}
	}
	if (!usata) throw wrong
	touchAppPassword(usata)
	req.device = usata.label
	return user
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
	try {
		req.user = authenticate(req)
		next()
	} catch (err) {
		sendError(req, res, err)
	}
}
