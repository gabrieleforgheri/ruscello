import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { initDb } from './db.ts'
import { authRouter, requireAdmin } from './oidc.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-oidc-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

// un authentik finto: discovery e token, con i claim che decide il test
let claims: Record<string, unknown> = {}
const idp = express()
idp.use(express.urlencoded({ extended: false }))
const idpServer = idp.listen(0)
const issuer = `http://127.0.0.1:${(idpServer.address() as AddressInfo).port}/application/o/ruscello-admin/`
idp.get('/application/o/ruscello-admin/.well-known/openid-configuration', (_req, res) =>
	res.json({ issuer, authorization_endpoint: `${issuer}authorize`, token_endpoint: `${issuer}token` })
)
idp.post('/application/o/ruscello-admin/token', (req, res) => {
	if (req.headers.authorization !== `Basic ${Buffer.from('cid:segreto').toString('base64')}` || req.body.code !== 'buono')
		return res.status(400).json({ error: 'invalid_grant' })
	const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
	res.json({ id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.firma` })
})

process.env.OIDC_ISSUER = issuer
process.env.OIDC_CLIENT_ID = 'cid'
process.env.OIDC_CLIENT_SECRET = 'segreto'

const app = express()
app.use('/admin/auth', authRouter())
app.use('/admin', requireAdmin, (_req, res) => res.json({ ok: true }))
const server = app.listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
after(() => {
	server.close()
	idpServer.close()
})

const get = (path: string, cookie = '', accept = 'application/json') =>
	fetch(base + path, { redirect: 'manual', headers: { cookie, accept } })
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ')

/** Fa il giro completo e restituisce la risposta del callback. */
async function login(extra: Record<string, unknown> = {}, next = '/admin/utenti') {
	const start = await get(`/admin/auth/login?next=${encodeURIComponent(next)}`)
	const to = new URL(start.headers.get('location')!)
	claims = { iss: issuer, aud: 'cid', exp: Date.now() / 1000 + 60, nonce: to.searchParams.get('nonce'), sub: 'abc', name: 'Gab', groups: ['svc-ruscello-admin'], ...extra }
	return get(`/admin/auth/callback?code=buono&state=${to.searchParams.get('state')}`, cookieOf(start))
}

test('senza sessione una pagina va al login, una chiamata API riceve 401 senza finestra del browser', async () => {
	const page = await get('/admin/', '', 'text/html')
	assert.equal(page.status, 302)
	assert.match(page.headers.get('location')!, /^\/admin\/auth\/login\?next=/)
	const api = await get('/admin/api/state', '', '*/*') // come il fetch della pagina
	assert.equal(api.status, 401)
	assert.equal(api.headers.get('www-authenticate'), null)
})

test('il giro completo apre la sessione e torna dove si era', async () => {
	const back = await login()
	assert.equal(back.status, 302)
	assert.equal(back.headers.get('location'), '/admin/utenti')
	assert.equal((await get('/admin/api/state', cookieOf(back))).status, 200)
})

test('chi non e\' nel gruppo non entra', async () => {
	const back = await login({ groups: ['svc-musica'] })
	assert.equal(back.status, 403)
	assert.equal(cookieOf(back), '')
})

test('un nonce diverso o un token di un altro client non valgono', async () => {
	assert.equal((await login({ nonce: 'altro' })).status, 400)
	assert.equal((await login({ aud: 'altro-client' })).status, 400)
})

test('un callback senza lo stato del proprio login non vale', async () => {
	claims = {}
	assert.equal((await get('/admin/auth/callback?code=buono&state=inventato')).status, 400)
})

test('il ritorno dopo il login non esce dall\'admin', async () => {
	assert.equal((await login({}, 'https://evil.example/admin/')).headers.get('location'), '/admin/')
	assert.equal((await login({}, '//evil.example')).headers.get('location'), '/admin/')
})

test('il sito entra con il suo token, e solo con quello', async () => {
	const site = (token: string) =>
		fetch(`${base}/admin/api/state`, { headers: { 'x-yg-admin-token': token, 'x-yg-utente': encodeURIComponent('Gab <g@x>') } })
	process.env.YG_ADMIN_TOKEN = 'a'.repeat(40)
	process.env.YG_PORTAL_TOKEN = 'p'.repeat(40)
	assert.equal((await site('a'.repeat(40))).status, 200)
	assert.equal((await site('a'.repeat(39) + 'b')).status, 401)
	assert.equal((await site('p'.repeat(40))).status, 401) // il token delle app password non apre l'admin
	process.env.YG_PORTAL_TOKEN = 'a'.repeat(40) // stesso token per tutti e due: spento
	assert.equal((await site('a'.repeat(40))).status, 401)
	process.env.YG_ADMIN_TOKEN = 'corto'
	assert.equal((await site('corto')).status, 401)
	delete process.env.YG_ADMIN_TOKEN
	delete process.env.YG_PORTAL_TOKEN
})

test('un cookie alterato non apre niente', async () => {
	assert.equal((await get('/admin/api/state', 'ruscello_admin=AAAA.BBBB.CCCC')).status, 401)
})

test('a cookie sealed for something else is not an admin session', async () => {
	// what anyone gets, without logging in, by opening the login: same key, another purpose
	const login = await fetch(`${base}/admin/auth/login`, { redirect: 'manual' })
	const [name, value] = login.headers.getSetCookie()[0]!.split(';')[0]!.split('=') as [string, string]
	assert.equal(name, 'ruscello_oidc')
	const res = await fetch(`${base}/admin/api/state`, { headers: { cookie: `ruscello_admin=${value}` } })
	assert.equal(res.status, 401)
})
