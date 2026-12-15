import express from 'express'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initSecrets } from './secrets.ts'
import { createUser, getSetting, initDb, listUsers } from './db.ts'
import { initCache, startSweeper } from './cache.ts'
import { pruneEntities } from './catalog.ts'
import { reloadPool } from './deezer.ts'
import { startExit } from './uscita.ts'
import { warmSpotifySearch } from './spotify.ts'
import { subsonicRouter } from './subsonic/index.ts'
import { adminRouter } from './admin.ts'
import { webRouter } from './web.ts'
import { portaleRouter } from './portale.ts'
import { authRouter } from './oidc.ts'
import { webAuthRouter } from './sso.ts'
import { appRouter, jsonBody } from './app.ts'
import { initCovers } from './covers.ts'
import { startNotices } from './avvisi.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.DATA_DIR ?? './data'
// Due ascoltatori distinti: l'API Subsonic e' quella che ha senso esporre,
// l'amministrazione custodisce ARL e password e resta su un indirizzo privato.
const port = Number(process.env.PORT ?? 4533)
const adminPort = Number(process.env.ADMIN_PORT ?? 4534)

initSecrets(dataDir)
initDb(dataDir)
initCache(dataDir)
initCovers(dataDir)
startSweeper()

if (listUsers().length === 0) {
	const password = randomBytes(9).toString('base64url')
	createUser('admin', password, true)
	console.log('\n  Primo avvio: creato utente amministratore')
	console.log(`  utente: admin   password: ${password}\n`)
}

// before the logins: if Deezer blocks the IP, they go through the proxy too
await startExit(reloadPool)
warmSpotifySearch()
await reloadPool()
startNotices()

// once a day, the first time when the startup is long over
const prune = () => void pruneEntities().catch((err) => console.error('[catalogo] pulizia:', (err as Error).message))
setTimeout(prune, 600_000).unref()
setInterval(prune, 86_400_000).unref()

// Il portale manda le playlist da importare (fino a 1000 brani) in un JSON
// solo: sulla porta di amministrazione il limite e' piu' largo.
function base(jsonLimit = '100kb') {
	const app = express()
	app.disable('x-powered-by')
	app.use(express.urlencoded({ extended: false }))
	app.use(jsonBody(jsonLimit))
	return app
}

const api = base()
api.use('/rest', subsonicRouter())
// il login del player nel browser con yrb4g.com (sso.ts)
api.use('/auth', webAuthRouter())
// yG Music, il player nel browser e sul telefono (app.ts); la radice ci porta
const app = appRouter(process.env.APP_DIR ?? join(here, '..', 'app', 'dist'))
if (app) api.use('/app', app)
api.use(webRouter(join(here, '..', 'brand')))

const admin = base('1mb')
// il login con authentik sta fuori dal controllo di accesso: e' da li' che si entra
admin.use('/admin/auth', authRouter())
admin.use('/admin', adminRouter())
// API del portale: montata solo se c'e' il token in ambiente (vedi portale.ts).
const portale = portaleRouter()
if (portale) admin.use('/portale', portale)
admin.use('/admin', express.static(join(here, 'public')))
admin.get('/', (_req, res) => res.redirect('/admin/'))

api.listen(port, () => {
	console.log(`${getSetting('serverName')}`)
	console.log(`  client Subsonic/Navidrome: porta ${port}`)
	if (app) console.log(`  yG Music:                  porta ${port}, /app/`)
})
admin.listen(adminPort, () => {
	console.log(`  amministrazione:           porta ${adminPort}, /admin/`)
	if (portale) console.log(`  API del portale:           porta ${adminPort}, /portale/`)
})
