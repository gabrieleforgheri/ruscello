import type { Request, Response } from 'express'

export const API_VERSION = '1.16.1'
export const SERVER_TYPE = 'ruscello'
export const SERVER_VERSION = '0.1.0'

export const ERR = {
	GENERIC: 0,
	MISSING_PARAM: 10,
	CLIENT_TOO_OLD: 20,
	SERVER_TOO_OLD: 30,
	WRONG_CREDENTIALS: 40,
	NOT_AUTHORIZED: 50,
	NOT_FOUND: 70
} as const

export class SubsonicError extends Error {
	code: number
	constructor(code: number, message: string) {
		super(message)
		this.code = code
	}
}

export const notFound = (what = 'Elemento non trovato') => new SubsonicError(ERR.NOT_FOUND, what)
export const missing = (param: string) => new SubsonicError(ERR.MISSING_PARAM, `Parametro mancante: ${param}`)

type Json = Record<string, any>

const esc = (s: string) =>
	String(s).replace(/[<>&'"]/g, (c) => `&${{ '<': 'lt', '>': 'gt', '&': 'amp', "'": 'apos', '"': 'quot' }[c]};`)

/** Serializza come vuole Subsonic: gli scalari diventano attributi, oggetti e
 *  array diventano elementi figli. `_text` diventa il contenuto testuale. */
function toXml(name: string, value: Json): string {
	const attrs: string[] = []
	const children: string[] = []
	let text = ''
	for (const [key, val] of Object.entries(value)) {
		if (val === undefined || val === null) continue
		if (key === '_text') {
			text = esc(String(val))
		} else if (Array.isArray(val)) {
			for (const item of val)
				children.push(
					item !== null && typeof item === 'object' ? toXml(key, item) : toXml(key, { _text: item })
				)
		} else if (typeof val === 'object') {
			children.push(toXml(key, val))
		} else {
			attrs.push(`${key}="${esc(String(val))}"`)
		}
	}
	const open = `<${name}${attrs.length ? ' ' + attrs.join(' ') : ''}`
	if (!children.length && !text) return `${open}/>`
	return `${open}>${text}${children.join('')}</${name}>`
}

function envelope(body: Json): Json {
	return {
		status: 'ok',
		version: API_VERSION,
		type: SERVER_TYPE,
		serverVersion: SERVER_VERSION,
		openSubsonic: true,
		...body
	}
}

/** In JSON gli array vuoti e i singoli figli seguono le stesse regole dell'XML
 *  ma i client si aspettano array veri: non tocchiamo nulla, li passiamo cosi'. */
export function send(req: Request, res: Response, body: Json = {}) {
	write(req, res, envelope(body))
}

export function sendError(req: Request, res: Response, err: unknown) {
	const code = err instanceof SubsonicError ? err.code : ERR.GENERIC
	const message = err instanceof Error ? err.message : 'Errore interno'
	if (!(err instanceof SubsonicError)) console.error('[subsonic]', err)
	// the reply had already begun: cut it, so the client sees it is incomplete
	if (res.headersSent) return void res.destroy()
	write(req, res, {
		status: 'failed',
		version: API_VERSION,
		type: SERVER_TYPE,
		serverVersion: SERVER_VERSION,
		openSubsonic: true,
		error: { code, message }
	})
}

function write(req: Request, res: Response, payload: Json) {
	const format = String(req.query.f ?? 'xml').toLowerCase()
	if (format === 'json' || format === 'jsonp') {
		const json = JSON.stringify({ 'subsonic-response': payload })
		const callback = req.query.callback
		// only a JavaScript name: anything else would be script of ours written by the caller
		if (format === 'jsonp' && typeof callback === 'string' && /^[A-Za-z_$][\w$.]{0,99}$/.test(callback)) {
			res.type('application/javascript').send(`${callback}(${json});`)
			return
		}
		res.type('application/json').send(json)
		return
	}
	res.type('application/xml').send(
		`<?xml version="1.0" encoding="UTF-8"?>` +
			toXml('subsonic-response', { xmlns: 'http://subsonic.org/restapi', ...payload })
	)
}
