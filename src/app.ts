import express, { type Router } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting, type User } from './db.ts'
import { pageSession, webSsoConfig } from './sso.ts'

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
