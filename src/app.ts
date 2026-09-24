import express, { type Router } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageSession, sessionUser } from './sso.ts'
import { isImage, MAX_COVER, saveCover } from './covers.ts'
import { writable } from './playlists.ts'
import * as stats from './stats.ts'
import { home } from './home.ts'
import { connectEnabled, connectRouter } from './connect.ts'
import { artistStats } from './spotify.ts'

/* yG Music: il player di music.yrb4g.com, nel browser e installato sul
 * telefono (cartella app/, Svelte). Rifa' Navify (github.com/fredric27/navify)
 * nel browser, perche' su iPhone non si installano app fuori dall'App Store.
 * Dal 24/09/2026 sostituisce Feishin anche sul computer: / porta qui (web.ts).
 * Il progetto e le decisioni sono in app/PROGETTO.md.
 *
 * Stessa origine dell'API: il cookie della sessione (sso.ts) vale anche per
 * le chiamate /rest dell'app, e il login e' quello di yrb4g.com. */

/** Il JSON delle richieste, per tutto il server tranne Connect: Connect ha il
 *  suo limite, dopo il login (connect.ts). La coda di una playlist lunga
 *  supera i 100 kB e qui veniva rifiutata prima di arrivarci: il server
 *  teneva la coda vecchia, e "suona sul Mac" faceva ripartire quella (un
 *  brano in pausa da un quarto d'ora) invece di quella del telefono. */
export function jsonBody(limit: string): express.RequestHandler {
	const json = express.json({ limit })
	return (req, res, next) => (req.path.startsWith('/app/api/connect/') ? next() : json(req, res, next))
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
		// senza sessione si passa dal login di yrb4g.com e si torna qui
		if (!pageSession(req)) {
			res.redirect(`/auth/login?torna=${encodeURIComponent(req.originalUrl)}`)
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
		res.json({ username: req.user!.username, admin: req.user!.is_admin === 1, connect: connectEnabled(req.user!.id) })
	})

	// Le statistiche d'ascolto dell'utente (le stesse del pannello, stats.ts),
	// senza le parti che parlano degli altri utenti.
	api.get('/statistiche', (req, res) => {
		const p = stats.period(String(req.query.range ?? '30d')) ?? stats.period('30d')!
		const r = stats.report(req.user!.id, p)
		res.json({ range: r.range, overview: r.overview, lifetime: r.lifetime, top: r.top, pulse: r.pulse, clock: r.clock })
	})

	// la Home: recenti veri, consigli e classifiche (home.ts). `seme` sono gli
	// artisti che l'app ha appena suonato.
	api.get('/home', async (req, res) => {
		const seeds = ([] as unknown[]).concat(req.query.seme ?? []).map(String).slice(0, 5)
		res.json(await home(req.user!.id, seeds))
	})

	// gli ascolti di Spotify nella pagina di un artista (spotify.ts)
	api.get('/artista/:id/ascolti', async (req, res) => {
		res.set('Cache-Control', 'private, max-age=3600')
		res.json(await artistStats(req.params.id).catch(() => ({ plays: {} })))
	})

	// Connect: i dispositivi dell'utente si vedono e si comandano (connect.ts)
	api.use(connectRouter())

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
