/* Il client Subsonic dell'app. Niente credenziali: l'app sta sulla stessa
 * origine di Ruscello e vale il cookie della sessione (src/sso.ts), che il
 * server accetta solo con Sec-Fetch-Site: same-origin, cioe' da qui. */

export type Song = {
	id: string
	title: string
	artist?: string
	artistId?: string
	album?: string
	albumId?: string
	coverArt?: string
	duration?: number
	track?: number
	starred?: string
}

export type Album = {
	id: string
	name: string
	artist?: string
	artistId?: string
	coverArt?: string
	songCount?: number
	year?: number
	song?: Song[]
}

const COMMON = { f: 'json', v: '1.16.1', c: 'yG Music' }

/** La sessione e' finita (30 giorni, o "Esci" altrove): api() rimanda al
 *  login, che poi torna alla pagina in cui si era. */
export class NoSession extends Error {}

function query(params: Record<string, string | number | undefined>): string {
	const q = new URLSearchParams(COMMON)
	for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v))
	return q.toString()
}

export async function api<T = Record<string, unknown>>(method: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
	const res = await fetch(`/rest/${method}?${query(params)}`, { credentials: 'same-origin' })
	const body = (await res.json())['subsonic-response']
	if (body.status !== 'ok') {
		// senza un cookie valido il server cerca le credenziali Subsonic: manca "u"
		if (body.error?.code === 40 || body.error?.message === 'Parametro mancante: u') {
			login()
			throw new NoSession()
		}
		throw new Error(body.error?.message ?? method)
	}
	return body as T
}

export const coverUrl = (id: string | undefined, size = 300) => (id ? `/rest/getCoverArt?${query({ id, size })}` : '')
export const streamUrl = (id: string, maxBitRate?: number) => `/rest/stream?${query({ id, maxBitRate })}`

export function login() {
	location.href = `/auth/login?torna=${encodeURIComponent(location.pathname)}`
}
