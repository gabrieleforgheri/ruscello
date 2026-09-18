import express, { type Router } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting } from './db.ts'

/* Interfaccia web: Feishin, servito da Ruscello sulla stessa origine
 * dell'API. I client Subsonic chiamano solo /rest/..., quindi la radice e'
 * libera: chi apre music.yrb4g.com nel browser trova il player, e le app
 * continuano a usare lo stesso indirizzo senza aggiungere percorsi.
 *
 * I file arrivano dall'immagine ufficiale di Feishin al momento della build
 * (vedi Dockerfile). Senza la cartella, in sviluppo, non si monta niente. */

/** Riempie il template ufficiale di Feishin (`window.X = "${X}"`). Le chiavi
 *  non impostate restano stringhe vuote, come fa l'envsubst dell'immagine
 *  originale: Feishin le tratta come "usa il default". */
export function settingsJs(template: string, values: Record<string, string>): string {
	// dentro una stringa JS tra doppi apici: JSON.stringify fa l'escape giusto
	return template.replace(/\$\{(\w+)\}/g, (_, key: string) => JSON.stringify(values[key] ?? '').slice(1, -1))
}

export function webRouter(dir: string): Router | undefined {
	const template = join(dir, 'settings.js.template')
	if (!existsSync(join(dir, 'index.html')) || !existsSync(template)) return undefined
	const tpl = readFileSync(template, 'utf8')

	const router = express.Router()
	router.get('/settings.js', (req, res) => {
		// L'indirizzo del server e' quello da cui la pagina e' stata aperta: stessa
		// origine, niente CORS, e dietro al proxy vale l'https del proxy.
		const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol
		res
			.type('application/javascript')
			.set('Cache-Control', 'no-store')
			.send(
				settingsJs(tpl, {
					SERVER_URL: `${proto}://${req.get('host')}`,
					SERVER_NAME: getSetting('serverName') || 'Ruscello',
					SERVER_TYPE: 'subsonic',
					// Con il server bloccato il login chiede solo utente e password: il
					// player di questo dominio non si puo' puntare su un altro server.
					SERVER_LOCK: 'true',
					LEGACY_AUTHENTICATION: 'false',
					// Feishin carica altrimenti uno script di statistiche dal suo autore.
					ANALYTICS_DISABLED: 'true',
					FS_GENERAL_ACCENT: 'rgb(29, 185, 84)', // il verde di Spotify
					FS_GENERAL_LANGUAGE: getSetting('language') || 'it'
				})
			)
	})
	// Il titolo della scheda e' il nome del servizio, non "Feishin". Feishin lo
	// riscrive da JavaScript (anche col brano in riproduzione), quindi oltre al
	// <title> iniziale si intercetta la scrittura di document.title.
	const indexHtml = readFileSync(join(dir, 'index.html'), 'utf8')
	router.get(['/', '/index.html'], (_req, res) => {
		const name = getSetting('serverName') || 'Ruscello'
		// JSON.stringify fa l'escape per JS; "<" si neutralizza a parte perche'
		// lo script e' inline e "</script>" chiuderebbe il tag
		const jsName = JSON.stringify(name).replace(/</g, '\\u003c')
		const retitle = `<script>(()=>{const d=Object.getOwnPropertyDescriptor(Document.prototype,'title');Object.defineProperty(document,'title',{configurable:true,get(){return d.get.call(document)},set(v){d.set.call(document,String(v).replace(/Feishin/g,${jsName}))}})})()</script>`
		res
			.type('html')
			.set('Cache-Control', 'no-cache')
			.send(indexHtml.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(name)}</title>${retitle}`))
	})
	router.use(express.static(dir))
	return router
}

const escapeHtml = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
