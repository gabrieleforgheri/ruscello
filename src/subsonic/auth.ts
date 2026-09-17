import { createHash } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { getUser, userPassword, type User } from '../db.ts'
import { ERR, SubsonicError, sendError } from './response.ts'

declare global {
	// eslint-disable-next-line @typescript-eslint/no-namespace
	namespace Express {
		interface Request {
			user?: User
		}
	}
}

/** Subsonic manda o la password in chiaro/hex (p=), o token+salt
 *  (t=md5(password+salt), s=). Entrambi richiedono la password recuperabile. */
function passwordFromQuery(raw: string): string {
	if (raw.startsWith('enc:')) return Buffer.from(raw.slice(4), 'hex').toString('utf8')
	return raw
}

export function authenticate(req: Request): User {
	const q = req.query as Record<string, string | undefined>
	const username = q.u
	if (!username) throw new SubsonicError(ERR.MISSING_PARAM, 'Parametro mancante: u')
	const user = getUser(username)
	const wrong = new SubsonicError(ERR.WRONG_CREDENTIALS, 'Utente o password errati')
	if (!user) throw wrong

	const actual = userPassword(user)
	if (q.t && q.s) {
		const expected = createHash('md5').update(actual + q.s).digest('hex')
		if (expected.toLowerCase() !== q.t.toLowerCase()) throw wrong
	} else if (q.p) {
		if (passwordFromQuery(q.p) !== actual) throw wrong
	} else {
		throw new SubsonicError(ERR.MISSING_PARAM, 'Credenziali mancanti (p oppure t+s)')
	}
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
