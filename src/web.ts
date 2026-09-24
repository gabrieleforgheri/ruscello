import express, { type Router } from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting } from './db.ts'
import { pageSession, playerLogin, webSsoConfig } from './sso.ts'
import { appAllowed } from './app.ts'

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

/** Cosa del marchio cambia rispetto a Feishin: logo al posto del sottomarino
 *  di OpenSubsonic nel login (e dell'etichetta "OpenSubsonic" sotto il nome),
 *  icona della scheda, icone dell'app installabile. Iniettato nella pagina e
 *  non nelle impostazioni di Feishin, che valgono solo al primo avvio di un
 *  browser: chi l'aveva gia' aperto non vedrebbe il cambio. */
const BRAND_HEAD = `<link rel="icon" href="/brand/favicon.ico" /><link rel="apple-touch-icon" href="/brand/icon-180.png" /><style>img[alt="OpenSubsonic"]{content:url(/brand/logo.png)}img[alt="OpenSubsonic"]~[data-size="sm"]{display:none}</style>`

/** Telefoni e tablet vanno a yG Music (/app/, app.ts); il computer resta su
 *  Feishin. Lo decide il browser (puntatore "coarse" = dito), non il server:
 *  Safari su iPad si presenta come un Mac. `?classico` lascia Feishin anche
 *  al telefono. Solo per chi l'app la puo' aprire, o /app/ lo rimanderebbe
 *  qui e qui a /app/, all'infinito. */
export const TO_APP = `<script>if(matchMedia('(pointer: coarse)').matches&&!/[?&]classico/.test(location.search))location.replace('/app/')</script>`

/** Un solo concetto di artista. Feishin distingue "Artisti" e "Artisti album"
 *  (una distinzione di Navidrome), ma qui sono la stessa lista: resta solo
 *  quella che apre la pagina completa dell'artista (discografia, brani,
 *  radio), rinominata "Artisti" nella traduzione (vedi Dockerfile). Nelle
 *  info di un brano la riga "Artista" (l'artista dell'album) si toglie: la
 *  riga "Artisti" li mostra gia' tutti, ognuno cliccabile; solo se c'e',
 *  cosi' le info di un album non restano senza artista. Un'etichetta non si
 *  seleziona in CSS, quindi la si cerca quando la finestra compare. */
const ONE_ARTIST_CONCEPT = `<style>a[href="#/library/artists"]{display:none}</style><script>new MutationObserver(()=>{for(const th of document.querySelectorAll('[role=dialog] th'))if(th.textContent.trim()==='Artista'&&[...th.closest('table').querySelectorAll('th')].some(o=>o.textContent.trim()==='Artisti'))th.parentElement.style.display='none'}).observe(document.documentElement,{childList:true,subtree:true})</script>`

/** L'avviso sopra il modulo di login (impostazione `loginNotice`). Chi
 *  arrivava qui provava la password del suo account SSO: il login chiede
 *  invece una password per le app, e dove crearla lo dice solo questo.
 *  Feishin disegna il modulo da React, quindi lo si aggiunge quando il campo
 *  password compare, come per ONE_ARTIST_CONCEPT. Il testo si escapa qui;
 *  "<" non c'e' piu', quindi non puo' chiudere lo script. */
export function loginNotice(text: string): string {
	if (!text.trim()) return ''
	const html = escapeHtml(text.trim()).replace(
		/https:\/\/[^\s<]*[^\s<.,;:!?)]/g,
		(url) => `<a href="${url}" target="_blank" rel="noopener">${url.slice(8)}</a>`
	)
	return `<style>#ruscello-avviso{margin:0 0 16px;padding:12px 14px;border-radius:8px;background:rgba(29,185,84,.12);font-size:14px;line-height:1.45}#ruscello-avviso a{color:rgb(29,185,84)}</style><script>new MutationObserver(()=>{const f=document.querySelector('input[type=password]')?.closest('form');if(!f||document.getElementById('ruscello-avviso'))return;const p=document.createElement('p');p.id='ruscello-avviso';p.innerHTML=${JSON.stringify(html)};f.before(p)}).observe(document.documentElement,{childList:true,subtree:true})</script>`
}

/** Senza questo, chi apre il player la prima volta (e tutti dopo ogni
 *  aggiornamento) trova sopra al login il changelog di Feishin, in inglese.
 *  Feishin lo mostra se localStorage "version" non e' la sua versione: la si
 *  scrive prima che l'app parta. */
export function skipReleaseNotes(version: string): string {
	return /^[\w.-]+$/.test(version) ? `<script>localStorage.setItem('version',${JSON.stringify(JSON.stringify(version))})</script>` : ''
}

export function webRouter(dir: string, brandDir?: string): Router | undefined {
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
	const brand = brandDir && existsSync(join(brandDir, 'logo.png')) ? brandDir : undefined
	const versionFile = join(dir, 'feishin-version')
	const noReleaseNotes = existsSync(versionFile) ? skipReleaseNotes(readFileSync(versionFile, 'utf8').trim()) : ''
	const manifest = JSON.parse(readFileSync(join(dir, 'assets', 'manifest.webmanifest'), 'utf8'))
	router.get(['/', '/index.html'], (req, res) => {
		// Col login di yrb4g.com attivo, il player si apre solo con una sessione:
		// senza, si va dritti al login (sso.ts), senza passare dal modulo di Feishin.
		const session = webSsoConfig() ? pageSession(req) : undefined
		if (webSsoConfig() && !session) {
			res.redirect('/auth/login')
			return
		}
		const name = getSetting('serverName') || 'Ruscello'
		// JSON.stringify fa l'escape per JS; "<" si neutralizza a parte perche'
		// lo script e' inline e "</script>" chiuderebbe il tag
		const jsName = JSON.stringify(name).replace(/</g, '\\u003c')
		const retitle = `<script>(()=>{const d=Object.getOwnPropertyDescriptor(Document.prototype,'title');Object.defineProperty(document,'title',{configurable:true,get(){return d.get.call(document)},set(v){d.set.call(document,String(v).replace(/Feishin/g,${jsName}))}})})()</script>`
		res
			.type('html')
			.set('Cache-Control', 'no-cache')
			.send(
				indexHtml
					.replace(/<link rel="icon"[^>]*>/, brand ? '' : '$&')
					.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(name)}</title>${session && appAllowed(session.user) ? TO_APP : ''}${retitle}${brand ? BRAND_HEAD : ''}${ONE_ARTIST_CONCEPT}${noReleaseNotes}${session ? playerLogin(session.user, session.token, name) : loginNotice(getSetting('loginNotice'))}`)
			)
	})
	// L'app installabile ("aggiungi alla schermata Home") prende nome e icone da
	// qui: senza, sul telefono comparirebbe "Feishin" col suo logo.
	router.get('/assets/manifest.webmanifest', (_req, res) => {
		const name = getSetting('serverName') || 'Ruscello'
		res.type('application/manifest+json').send({
			...manifest,
			name,
			short_name: name,
			description: name,
			background_color: '#000000',
			theme_color: '#000000',
			...(brand && {
				icons: [
					{ sizes: '192x192', src: '/brand/icon-192.png', type: 'image/png' },
					{ purpose: 'any', sizes: '512x512', src: '/brand/icon-512.png', type: 'image/png' }
				]
			})
		})
	})
	if (brand) {
		router.get('/assets/favicon.ico', (_req, res) => res.sendFile(join(brand, 'favicon.ico')))
		router.use('/brand', express.static(brand))
	}
	router.use(express.static(dir))
	return router
}

const escapeHtml = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
