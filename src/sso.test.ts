import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { getUser, initDb } from './db.ts'
import { playerLogin, webAuthRouter } from './sso.ts'
import { subsonicRouter } from './subsonic/index.ts'
import { webRouter } from './web.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-sso-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

// un authentik finto, come in oidc.test.ts
let claims: Record<string, unknown> = {}
const idp = express()
idp.use(express.urlencoded({ extended: false }))
const idpServer = idp.listen(0)
const issuer = `http://127.0.0.1:${(idpServer.address() as AddressInfo).port}/application/o/musica-web/`
idp.get('/application/o/musica-web/.well-known/openid-configuration', (_req, res) =>
	res.json({ issuer, authorization_endpoint: `${issuer}authorize`, token_endpoint: `${issuer}token` })
)
idp.post('/application/o/musica-web/token', (req, res) => {
	if (req.body.code !== 'buono') return res.status(400).json({ error: 'invalid_grant' })
	const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
	res.json({ id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.firma` })
})
process.env.WEB_OIDC_ISSUER = issuer
process.env.WEB_OIDC_CLIENT_ID = 'web'
process.env.WEB_OIDC_CLIENT_SECRET = 'segreto'

// un Feishin finto: quanto basta a webRouter
const web = join(dir, 'web')
mkdirSync(join(web, 'assets'), { recursive: true })
writeFileSync(join(web, 'index.html'), '<html><head><title>Feishin</title></head><body></body></html>')
writeFileSync(join(web, 'settings.js.template'), 'window.SERVER_URL="${SERVER_URL}"')
writeFileSync(join(web, 'assets', 'manifest.webmanifest'), '{}')

const app = express()
app.use('/rest', subsonicRouter())
app.use('/auth', webAuthRouter())
app.use(webRouter(web)!)
const server = app.listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
after(() => {
	server.close()
	idpServer.close()
})

const get = (path: string, headers: Record<string, string> = {}) => fetch(base + path, { redirect: 'manual', headers })
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ')

/** Il giro intero: /auth/login, poi authentik rimanda al callback col code. */
async function login(who: Record<string, unknown>) {
	const start = await get('/auth/login')
	const state = new URL(start.headers.get('location')!).searchParams.get('state')!
	const nonce = new URL(start.headers.get('location')!).searchParams.get('nonce')!
	claims = { iss: issuer, aud: 'web', exp: Math.floor(Date.now() / 1000) + 60, nonce, sub: 'x', ...who }
	return get(`/auth/callback?code=buono&state=${state}`, { cookie: cookieOf(start) })
}

test('senza sessione il player porta dritto al login di yrb4g.com', async () => {
	const res = await get('/')
	assert.equal(res.status, 302)
	assert.equal(res.headers.get('location'), '/auth/login')
	const start = await get('/auth/login')
	assert.ok(start.headers.get('location')!.startsWith(`${issuer}authorize?`))
	assert.ok(start.headers.get('location')!.includes(encodeURIComponent(`${base}/auth/callback`)))
})

test('chi non e\' in svc-musica trova una pagina nostra, non una sessione', async () => {
	const res = await login({ email: 'fuori@e.invalid', preferred_username: 'fuori', groups: ['altro'] })
	assert.equal(res.status, 403)
	assert.match(await res.text(), /non è attiva per te/)
	assert.equal(cookieOf(res), '')
	assert.equal(getUser('fuori'), undefined, 'nessun utente musica creato')
})

test('col gruppo: sessione, utente collegato per email, e il player si apre gia\' collegato', async () => {
	const res = await login({ email: 'Tizio@E.invalid', preferred_username: 'tizio', groups: ['svc-musica'] })
	assert.equal(res.status, 302)
	assert.equal(res.headers.get('location'), '/')
	const cookie = cookieOf(res)
	assert.match(cookie, /^ruscello_web=/)
	assert.match(res.headers.getSetCookie().join(), /HttpOnly; SameSite=Lax; Max-Age=2592000/)
	assert.equal(getUser('tizio')?.email, 'tizio@e.invalid')

	const page = await (await get('/', { cookie })).text()
	assert.ok(page.includes('store_authentication') && page.includes('"u":"tizio"'))
	assert.ok(!page.includes(cookie.split('=')[1]!), 'il token non finisce nella pagina')

	// Subsonic col cookie: solo dallo stesso sito
	const ping = (headers: Record<string, string>) => get('/rest/ping?u=tizio&t=sso&s=sso&f=json&c=Feishin&v=1.16.1', headers).then((r) => r.json() as Promise<{ 'subsonic-response': { status: string } }>)
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'same-origin' }))['subsonic-response'].status, 'ok')
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'cross-site' }))['subsonic-response'].status, 'failed', 'un link da un altro sito non usa la sessione')
	assert.equal((await ping({ cookie }))['subsonic-response'].status, 'failed', 'senza Sec-Fetch-Site niente sessione')

	// uscire chiude la sessione
	const out = await get('/auth/logout', { cookie })
	assert.match(await out.text(), /Sei uscito dalla musica/)
	assert.match(out.headers.getSetCookie().join(), /ruscello_web=;.*Max-Age=0/)
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'same-origin' }))['subsonic-response'].status, 'failed')
	assert.equal((await get('/', { cookie })).headers.get('location'), '/auth/login')
})

test('un ritorno senza il cookie del login riparte da capo invece di dare errore', async () => {
	const res = await get('/auth/callback?code=buono&state=vecchio')
	assert.equal(res.headers.get('location'), '/auth/login')
})

test('lo script del player non si puo\' chiudere con un nome utente', () => {
	const s = playerLogin({ username: '</script><b>', is_admin: 0 }, 'token', 'Musica')
	assert.equal(s.match(/<\/script>/g)?.length, 1)
	assert.ok(!s.includes('token"'), 'nella pagina c\'e\' solo un\'impronta del token')
})
