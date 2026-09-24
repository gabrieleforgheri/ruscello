import express, { type Router } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting, type User } from './db.ts'
import { pageSession, sessionUser, webSsoConfig } from './sso.ts'
import { isImage, MAX_COVER, saveCover } from './covers.ts'
import { writable } from './playlists.ts'
import * as stats from './stats.ts'

/* yG Music: la web app per il telefono (cartella app/, Svelte), su /app/.
 * Rifà Navify (github.com/fredric27/navify) nel browser, per chi ha un iPhone
 * e non puo' installare app fuori dall'App Store. Il progetto e le decisioni
 * sono in app/PROGETTO.md.
 *
 * Stessa origine del player: il cookie della sessione (sso.ts) vale anche per
 * le chiamate /rest dell'app, e il login e' lo stesso.
 *
 * IN PROVA. La apre solo chi e' amministratore su Ruscello o e' scritto in
 * `appUtenti`; gli altri tornano a Feishin. Quando l'app sostituisce Feishin
 * sul telefono, `appUtenti` diventa "*". */

export function appAllowed(user: Pick<User, 'username' | 'is_admin'>, list = getSetting('appUtenti')): boolean {
	const names = list.split(/[\s,]+/).filter(Boolean)
	return user.is_admin === 1 || names.includes('*') || names.includes(user.username)
}

export function appRouter(dir: string): Router | undefined {
	if (!existsSync(join(dir, 'index.html'))) return undefined
	const router = express.Router()
	const indexHtml = readFileSync(join(dir, 'index.html'), 'utf8')

	// I file di Vite hanno l'impronta nel nome: si tengono un anno.
	router.use('/assets', express.static(join(dir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
	router.use('/api', apiRouter())
	// Il resto dei file (manifest, font) e' pubblico come il codice: il
	// browser scarica il manifest senza cookie. Dietro al login ci sono i dati.
	router.use(express.static(dir, { index: false }))

	// Ogni altro percorso e' una pagina dell'app (il router e' nel client).
	router.get('/{*pagina}', (req, res) => {
		const session = webSsoConfig() ? pageSession(req) : undefined
		if (!session) {
			// senza il login di yrb4g.com l'app non ha modo di entrare
			res.redirect(webSsoConfig() ? `/auth/login?torna=${encodeURIComponent(req.originalUrl)}` : '/')
			return
		}
		if (!appAllowed(session.user)) {
			res.redirect('/')
			return
		}
		res.type('html').set('Cache-Control', 'no-cache').send(indexHtml)
	})
	return router
}

/** Le poche cose dell'app che Subsonic non prevede. Solo con la sessione e
 *  dallo stesso sito (sessionUser controlla Sec-Fetch-Site), come /rest. */
function apiRouter() {
	const api = express.Router()
	api.use((req, res, next) => {
		const user = sessionUser(req)
		if (!user) return void res.status(401).json({ error: 'sessione' })
		req.user = user
		next()
	})

	// chi e' collegato: l'iniziale in cima alla Home e il menu
	api.get('/io', (req, res) => {
		res.json({ username: req.user!.username, admin: req.user!.is_admin === 1 })
	})

	// Le statistiche d'ascolto dell'utente (le stesse del pannello, stats.ts),
	// senza le parti che parlano degli altri utenti.
	api.get('/statistiche', (req, res) => {
		const p = stats.period(String(req.query.range ?? '30d')) ?? stats.period('30d')!
		const r = stats.report(req.user!.id, p)
		res.json({ range: r.range, overview: r.overview, lifetime: r.lifetime, top: r.top, pulse: r.pulse, clock: r.clock })
	})

	api.post('/playlist/:id/copertina', express.raw({ type: ['image/jpeg', 'image/png'], limit: MAX_COVER }), (req, res) => {
		let playlist
		try {
			playlist = writable(String(req.params.id), req.user!)
		} catch {
			return void res.status(404).json({ error: 'playlist' })
		}
		if (!Buffer.isBuffer(req.body) || !isImage(req.body)) return void res.status(400).json({ error: 'immagine' })
		saveCover(playlist.id, req.body)
		res.json({ coverArt: `pl-${playlist.id}` })
	})
	return api
}
