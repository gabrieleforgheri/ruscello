import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { createUser, deleteUser, initDb, setSetting } from './db.ts'
import { authRouter, requireAdmin } from './oidc.ts'
import { accentFromCss, homeFromIssuer } from './brand.ts'

// The dashboard without an SSO: Ruscello's own login page and look.
const dir = mkdtempSync(join(tmpdir(), 'ruscello-login-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
for (const k of ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET']) delete process.env[k]
initSecrets(dir)
initDb(dir)
createUser('capo', 'giusta', true)
createUser('ospite', 'giusta', false)

const app = express()
app.use(express.urlencoded({ extended: false }))
app.use('/admin/auth', authRouter())
app.use('/admin', requireAdmin, (_req, res) => res.json({ ok: true }))
const server = app.listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
after(() => server.close())

const post = (body: Record<string, string>, site = 'same-origin') =>
	fetch(`${base}/admin/auth/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': site }, body: new URLSearchParams(body) })
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')

test('without a session a page goes to the login page, an API call gets 401 without the browser box', async () => {
	const page = await fetch(`${base}/admin/`, { redirect: 'manual' })
	assert.equal(page.status, 302)
	assert.match(page.headers.get('location')!, /^\/admin\/auth\/login\?next=/)
	const api = await fetch(`${base}/admin/api/state`)
	assert.equal(api.status, 401)
	assert.equal(api.headers.get('www-authenticate'), null)
	const login = await fetch(`${base}/admin/auth/login`)
	assert.equal(login.status, 200)
	assert.match(await login.text(), /name="password"/)
})

test('the right admin password opens a session and goes back where it was', async () => {
	const res = await post({ username: 'capo', password: 'giusta', next: '/admin/#/utenti' })
	assert.equal(res.status, 303)
	assert.equal(res.headers.get('location'), '/admin/#/utenti')
	assert.equal((await fetch(`${base}/admin/api/state`, { headers: { cookie: cookieOf(res) } })).status, 200)
})

test('a deleted admin loses the dashboard at once', async () => {
	const admin = createUser('ex', 'giusta', true)
	const cookie = cookieOf(await post({ username: 'ex', password: 'giusta' }))
	const status = async () => (await fetch(`${base}/admin/api/state`, { headers: { cookie } })).status
	assert.equal(await status(), 200)
	deleteUser(admin.id)
	assert.equal(await status(), 401)
})

test('a wrong password, a non-admin, a foreign site or an outside next do not get in', async () => {
	const wrong = await post({ username: 'capo', password: 'sbagliata' })
	assert.match(wrong.headers.get('location')!, /errore=credenziali/)
	assert.equal(cookieOf(wrong), '')
	assert.match((await post({ username: 'ospite', password: 'giusta' })).headers.get('location')!, /errore=credenziali/)
	assert.equal((await post({ username: 'capo', password: 'giusta' }, 'cross-site')).status, 403)
	assert.equal((await post({ username: 'capo', password: 'giusta', next: 'https://evil.example/' })).headers.get('location'), '/admin/')
})

test('ten failures from one address make it wait, even with the right password', async () => {
	for (let i = 0; i < 10; i++) await post({ username: 'capo', password: 'no' })
	const res = await post({ username: 'capo', password: 'giusta' })
	assert.match(res.headers.get('location')!, /errore=troppi/)
	assert.equal(cookieOf(res), '')
})

test('the look: Ruscello without an SSO, the settings win', async () => {
	const neutral = await (await fetch(`${base}/admin/auth/brand`)).json()
	assert.deepEqual(neutral, { name: 'Ruscello', accent: '#0e9f8e', logo: null, home: null, sso: null })
	setSetting('brandName', 'Casa Musica')
	setSetting('brandAccent', '#123456')
	const mine = (await (await fetch(`${base}/admin/auth/brand`)).json()) as { name: string; accent: string }
	assert.equal(mine.name, 'Casa Musica')
	assert.equal(mine.accent, '#123456')
	assert.equal((await fetch(`${base}/admin/auth/brand/logo`)).status, 404)
})

test('the SSO accent follows var() in authentik\'s CSS; the home is the issuer\'s domain', () => {
	assert.equal(accentFromCss(':root{--yg-accento: #2f6fed;} .x{--ak-accent: var(--yg-accento);}'), '#2f6fed')
	assert.equal(accentFromCss('--ak-accent: #0e9f8e;'), '#0e9f8e')
	assert.equal(accentFromCss('--ak-accent: red;'), undefined)
	assert.equal(accentFromCss(''), undefined)
	assert.equal(homeFromIssuer('https://id.example.com/application/o/x/'), 'https://example.com')
	assert.equal(homeFromIssuer('https://example.com/'), undefined)
	assert.equal(homeFromIssuer('http://127.0.0.1:9000/'), undefined)
})
