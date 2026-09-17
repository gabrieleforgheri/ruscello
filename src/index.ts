import express from 'express'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initSecrets } from './secrets.ts'
import { createUser, getSetting, initDb, listUsers } from './db.ts'
import { initCache, startSweeper } from './cache.ts'
import { reloadPool } from './deezer.ts'
import { subsonicRouter } from './subsonic/index.ts'
import { adminRouter } from './admin.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.DATA_DIR ?? './data'
const port = Number(process.env.PORT ?? 4533)

initSecrets(dataDir)
initDb(dataDir)
initCache(dataDir)
startSweeper()

if (listUsers().length === 0) {
	const password = randomBytes(9).toString('base64url')
	createUser('admin', password, true)
	console.log('\n  Primo avvio: creato utente amministratore')
	console.log(`  utente: admin   password: ${password}\n`)
}

await reloadPool()

const app = express()
app.disable('x-powered-by')
app.use(express.urlencoded({ extended: false }))
app.use(express.json())

app.use('/rest', subsonicRouter())
app.use('/admin', adminRouter())
app.use('/admin', express.static(join(here, 'public')))
app.get('/', (_req, res) => res.redirect('/admin/'))

app.listen(port, () => {
	console.log(`${getSetting('serverName')} in ascolto su http://localhost:${port}`)
	console.log(`  client Subsonic/Navidrome: http://localhost:${port}`)
	console.log(`  amministrazione:           http://localhost:${port}/admin/`)
})
