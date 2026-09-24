import express, { type Router } from 'express'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/* La radice di music.yrb4g.com. Fino al 24/09/2026 qui c'era Feishin (il
 * player web servito dall'immagine ufficiale); ora il player e' yG Music
 * (app.ts, /app/) per tutti, computer compresi, e / ci porta.
 *
 * Le app Subsonic parlano solo con /rest: per loro non cambia niente. */

export function webRouter(brandDir: string): Router {
	const router = express.Router()
	router.get(['/', '/index.html'], (_req, res) => res.redirect('/app/'))
	// Icone e logo: le usano l'app (manifest, icona sulla Home) e le pagine
	// del login (sso.ts)
	if (existsSync(join(brandDir, 'favicon.ico'))) {
		router.get('/favicon.ico', (_req, res) => res.sendFile(join(brandDir, 'favicon.ico')))
		router.use('/brand', express.static(brandDir, { maxAge: '1d' }))
	}
	return router
}
