import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { getUser, initDb, listAppPasswords } from './db.ts'
import { backTo, webAuthRouter } from './sso.ts'
import { appRouter, jsonBody } from './app.ts'
import { initCovers } from './covers.ts'
import { create } from './playlists.ts'
import { portaleRouter } from './portale.ts'
import { subsonicRouter } from './subsonic/index.ts'
import { webRouter } from './web.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-sso-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)
initCovers(dir)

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

// le icone (web.ts) e una yG Music finta (app.ts)
const brand = join(dir, 'brand')
mkdirSync(brand)
writeFileSync(join(brand, 'favicon.ico'), 'ico')
const appDir = join(dir, 'app')
mkdirSync(join(appDir, 'assets'), { recursive: true })
writeFileSync(join(appDir, 'index.html'), '<html><title>yG Music</title></html>')
writeFileSync(join(appDir, 'assets', 'index-abc.js'), 'ok')
writeFileSync(join(appDir, 'manifest.webmanifest'), '{}')

const app = express()
app.use(express.urlencoded({ extended: false }))
app.use(jsonBody('100kb'))
app.use('/rest', subsonicRouter())
app.use('/auth', webAuthRouter())
app.use('/portale', portaleRouter('p'.repeat(40))!)
app.use('/app', appRouter(appDir)!)
app.use(webRouter(brand))
const server = app.listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
after(() => {
	server.close()
	idpServer.close()
})

const get = (path: string, headers: Record<string, string> = {}) => fetch(base + path, { redirect: 'manual', headers })
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ')

/** Il giro intero: /auth/login, poi authentik rimanda al callback col code. */
async function login(who: Record<string, unknown>, from = '/auth/login') {
	const start = await get(from)
	const state = new URL(start.headers.get('location')!).searchParams.get('state')!
	const nonce = new URL(start.headers.get('location')!).searchParams.get('nonce')!
	claims = { iss: issuer, aud: 'web', exp: Math.floor(Date.now() / 1000) + 60, nonce, sub: 'x', ...who }
	return get(`/auth/callback?code=buono&state=${state}`, { cookie: cookieOf(start) })
}

test('la radice porta a yG Music, e senza sessione al login di yrb4g.com', async () => {
	const res = await get('/')
	assert.equal(res.status, 302)
	assert.equal(res.headers.get('location'), '/app/')
	assert.equal((await get('/app/')).headers.get('location'), '/auth/login?torna=%2Fapp%2F')
	assert.equal((await get('/favicon.ico')).status, 200)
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

test('col gruppo: sessione, utente collegato per email, e yG Music si apre', async () => {
	const res = await login({ email: 'Tizio@E.invalid', preferred_username: 'tizio', groups: ['svc-musica'] })
	assert.equal(res.status, 302)
	assert.equal(res.headers.get('location'), '/app/')
	const cookie = cookieOf(res)
	assert.match(cookie, /^ruscello_web=/)
	assert.match(res.headers.getSetCookie().join(), /HttpOnly; SameSite=Lax; Max-Age=2592000/)
	assert.equal(getUser('tizio')?.email, 'tizio@e.invalid')

	const page = await get('/app/', { cookie })
	assert.equal(page.status, 200)
	assert.ok(!(await page.text()).includes(cookie.split('=')[1]!), 'il token non finisce nella pagina')

	// Subsonic col cookie: solo dallo stesso sito
	const ping = (headers: Record<string, string>) => get('/rest/ping?u=tizio&t=sso&s=sso&f=json&c=yG%20Music&v=1.16.1', headers).then((r) => r.json() as Promise<{ 'subsonic-response': { status: string } }>)
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'same-origin' }))['subsonic-response'].status, 'ok')
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'cross-site' }))['subsonic-response'].status, 'failed', 'un link da un altro sito non usa la sessione')
	assert.equal((await ping({ cookie }))['subsonic-response'].status, 'failed', 'senza Sec-Fetch-Site niente sessione')

	// uscire chiude la sessione
	const out = await get('/auth/logout', { cookie })
	assert.match(await out.text(), /Sei uscito dalla musica/)
	assert.match(out.headers.getSetCookie().join(), /ruscello_web=;.*Max-Age=0/)
	assert.equal((await ping({ cookie, 'sec-fetch-site': 'same-origin' }))['subsonic-response'].status, 'failed')
	assert.equal((await get('/app/', { cookie })).headers.get('location'), '/auth/login?torna=%2Fapp%2F')
})

test('un ritorno senza il cookie del login riparte da capo invece di dare errore', async () => {
	const res = await get('/auth/callback?code=buono&state=vecchio')
	assert.equal(res.headers.get('location'), '/auth/login')
})

test('dopo il login si torna solo a una pagina della web app', () => {
	assert.equal(backTo('/app/album/12'), '/app/album/12')
	assert.equal(backTo('/app/'), '/app/')
	for (const bad of ['//altro.sito/app/', '/app//altro.sito', '/app/\\altro.sito', 'https://altro.sito/app/', '/admin/', undefined, ['/app/']])
		assert.equal(backTo(bad), '/app/', String(bad))
})

test('yG Music: login e ritorno alla pagina chiesta', async () => {
	const manifest = await get('/app/manifest.webmanifest')
	assert.equal(manifest.status, 200, 'il manifest si scarica senza cookie')
	assert.equal(manifest.headers.get('content-type'), 'application/manifest+json; charset=utf-8')
	assert.equal((await get('/app/assets/index-abc.js')).headers.get('cache-control'), 'public, max-age=31536000, immutable')
	const first = await get('/app/album/7')
	assert.equal(first.headers.get('location'), '/auth/login?torna=%2Fapp%2Falbum%2F7')

	const res = await login({ email: 'prova@e.invalid', preferred_username: 'prova', groups: ['svc-musica'] }, first.headers.get('location')!)
	assert.equal(res.headers.get('location'), '/app/album/7')
	const cookie = cookieOf(res)

	const page = await get('/app/album/7', { cookie })
	assert.equal(page.status, 200)
	assert.match(await page.text(), /yG Music/)
	assert.equal(page.headers.get('cache-control'), 'no-cache')
})

test('API di yG Music: solo con la sessione e dallo stesso sito', async () => {
	const res = await login({ email: 'api@e.invalid', preferred_username: 'api', groups: ['svc-musica'] })
	const cookie = cookieOf(res)
	assert.equal((await get('/app/api/io', { cookie })).status, 401, 'senza Sec-Fetch-Site niente')
	assert.equal((await get('/app/api/io', { 'sec-fetch-site': 'same-origin' })).status, 401, 'senza cookie niente')
	const io = await (await get('/app/api/io', { cookie, 'sec-fetch-site': 'same-origin' })).json()
	assert.deepEqual(io, { username: 'api', avatar: null, admin: false, connect: true, explicit: true, searchTypingMs: 400, likedGenresMin: 30, likedGenresMax: 15, wordLyricsRetryMs: 11000, warmAhead: 3 })
	const stats = (await (await get('/app/api/statistiche?range=7d', { cookie, 'sec-fetch-site': 'same-origin' })).json()) as { overview: { listens: number }; people?: unknown }
	assert.equal(stats.overview.listens, 0)
	assert.equal(stats.people, undefined, 'niente dati degli altri utenti')
})

test('SSO con foto profilo: salvata in users e risposta da /app/api/io', async () => {
	const avatarUrl = 'https://lh3.googleusercontent.com/a/foto-utente-123'
	const res = await login({ email: 'foto@e.invalid', preferred_username: 'foto', groups: ['svc-musica'], picture: avatarUrl })
	const cookie = cookieOf(res)
	assert.equal(getUser('foto')?.avatar, avatarUrl)
	const io = await (await get('/app/api/io', { cookie, 'sec-fetch-site': 'same-origin' })).json()
	assert.equal((io as { avatar?: string | null }).avatar, avatarUrl)
})

test('copertina di una playlist: solo il proprietario, solo immagini vere', async () => {
	const owner = cookieOf(await login({ email: 'cop@e.invalid', preferred_username: 'cop', groups: ['svc-musica'] }))
	const other = cookieOf(await login({ email: 'altro2@e.invalid', preferred_username: 'altro2', groups: ['svc-musica'] }))
	const id = create(getUser('cop')!, 'Mia', [])
	const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)])
	const post = (cookie: string, body: Buffer, type = 'image/jpeg') =>
		fetch(`${base}/app/api/playlist/${id}/copertina`, { method: 'POST', body, headers: { cookie, 'sec-fetch-site': 'same-origin', 'content-type': type } })
	assert.equal((await post(other, jpeg)).status, 404, 'la playlist di un altro')
	assert.equal((await post(owner, Buffer.from('<svg/>'), 'image/png')).status, 400, 'non e\' un\'immagine')
	const ok = await post(owner, jpeg)
	assert.equal(ok.status, 200)
	assert.deepEqual(await ok.json(), { coverArt: `pl-${id}` })
	const cover = await get(`/rest/getCoverArt?id=pl-${id}&f=json`, { cookie: owner, 'sec-fetch-site': 'same-origin' })
	assert.equal(cover.status, 200)
	assert.equal(cover.headers.get('cache-control'), 'no-cache')
	assert.deepEqual(Buffer.from(await cover.arrayBuffer()), jpeg)
	// someone else sees the cover of a private playlist only through its share link
	const h = { cookie: other, 'sec-fetch-site': 'same-origin' }
	// Subsonic errors answer 200 with an error body: the image is what must not come back
	const image = async (cid: string) => (await get(`/rest/getCoverArt?id=${cid}&f=json`, h)).headers.get('content-type')?.startsWith('image/')
	assert.equal(await image(`pl-${id}`), false)
	const pl = async (cookie: string, q = '') => ((await (await get(`/rest/getPlaylist?id=${id}${q}&f=json`, { cookie, 'sec-fetch-site': 'same-origin' })).json()) as any)['subsonic-response'].playlist
	const { chiave, coverArt } = await pl(owner)
	assert.equal(coverArt, `pl-${id}`, 'the owner needs no key')
	const shared = (await pl(other, `&chiave=${chiave}`)).coverArt
	assert.equal(shared, `pl-${id}.${chiave}`)
	assert.equal(await image(shared), true)
	assert.equal(await image(`pl-${id}.AAAAAAAAAAAAAAAAAAAAAA`), false, 'a wrong key')
})


test('Connect: i dispositivi si vedono, il comando arriva, spento non si apre', async () => {
	const cookie = cookieOf(await login({ email: 'conn@e.invalid', preferred_username: 'conn', groups: ['svc-musica'] }))
	const h = { cookie, 'sec-fetch-site': 'same-origin' }
	// legge gli eventi di un flusso finche' `until` non e' contento
	const open = async (device: string) => {
		const ctrl = new AbortController()
		const res = await fetch(`${base}/app/api/connect?device=${device}&name=${device}&kind=computer`, { headers: h, signal: ctrl.signal })
		const reader = res.body!.getReader()
		let buf = ''
		const next = async (event: string, until: (d: any) => boolean = () => true) => {
			for (;;) {
				const m = [...buf.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].find((x) => x[1] === event && until(JSON.parse(x[2]!)))
				if (m) {
					buf = buf.slice(m.index! + m[0].length)
					return JSON.parse(m[2]!)
				}
				const { value } = await reader.read()
				buf += new TextDecoder().decode(value)
			}
		}
		return { res, next, close: () => ctrl.abort() }
	}
	const post = (path: string, body: unknown) => fetch(`${base}/app/api${path}`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify(body) })

	const a = await open('a')
	const b = await open('b')
	after(() => (a.close(), b.close())) // un'asserzione fallita non lascia il server appeso
	assert.match(a.res.headers.get('content-type') ?? '', /^text\/event-stream/)
	await a.next('devices', (d) => d.devices.length === 2)
	assert.equal((await post('/connect/stato', { device: 'b', status: { song: { id: 'tr-1' }, playing: true, position: 12, duration: 200, session: 1 }, session: { q: 'coda' }, claim: true, sent: 1 })).status, 200)
	const seen = await a.next('devices', (d) => d.active === 'b')
	// un aggiornamento senza claim (a suonava ancora) non si riprende la musica
	await post('/connect/stato', { device: 'a', status: { song: { id: 'tr-2' }, playing: true, position: 1, duration: 200, session: 1 } })
	assert.equal((await a.next('devices', (d) => d.devices.find((x: any) => x.id === 'a')?.status?.playing)).active, 'b')
	assert.equal(seen.devices.find((d: any) => d.id === 'b').status.song.id, 'tr-1')
	assert.deepEqual(((await (await fetch(`${base}/app/api/connect/sessione?device=b`, { headers: h })).json()) as any).session, { q: 'coda' })
	// una richiesta partita prima (la coda lunga, lenta a salire) che arriva dopo la pausa non la annulla
	await post('/connect/stato', { device: 'b', status: { song: { id: 'tr-1' }, playing: false, position: 20, duration: 200, session: 1 }, sent: 2000 })
	await post('/connect/stato', { device: 'b', status: { song: { id: 'tr-1' }, playing: true, position: 19, duration: 200, session: 1 }, session: { q: 'nuova' }, sent: 1000 })
	const paused = ((await (await fetch(`${base}/app/api/connect/sessione?device=b`, { headers: h })).json()) as any)
	assert.equal(paused.status.playing, false)
	assert.deepEqual(paused.session, { q: 'nuova' }, 'la coda arrivata dopo resta, anche se il suo stato no')
	// la coda di una playlist lunga passa il limite generale di 100 kB
	const long = { q: 'x'.repeat(300_000) }
	assert.equal((await post('/connect/stato', { device: 'b', status: { song: { id: 'tr-1' }, playing: true, position: 13, duration: 200, session: 2 }, session: long })).status, 200)
	assert.equal(((await (await fetch(`${base}/app/api/connect/sessione?device=b`, { headers: h })).json()) as any).session.q.length, 300_000)
	await post('/connect/comando', { target: 'b', command: 'pause', from: 'a' })
	assert.deepEqual(await b.next('command'), { command: 'pause', value: null, from: 'a' })
	// b si ricollega (ricarica la pagina): la chiusura del vecchio flusso non lo toglie
	const b2 = await open('b')
	after(() => b2.close())
	b.close()
	await new Promise((r) => setTimeout(r, 100))
	assert.equal((await post('/connect/comando', { target: 'b', command: 'play', from: 'a' })).status, 200, 'b c\'e\' ancora')
	assert.equal((await b2.next('command')).command, 'play')
	b2.close()
	await a.next('devices', (d) => d.devices.length === 1 && d.active === null)
	a.close()

	await fetch(`${base}/app/api/impostazioni`, { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ connect: false }) })
	assert.equal((await fetch(`${base}/app/api/connect?device=c`, { headers: h })).status, 409)
	assert.equal(((await (await fetch(`${base}/app/api/io`, { headers: h })).json()) as any).connect, false)
})

test('native app: SSO gives a one-time code, code + PKCE verifier give an app password', async () => {
	const verifier = 'v'.repeat(43) + 'erifier'
	const challenge = createHash('sha256').update(verifier).digest('base64url')
	const from = `/auth/login?app=${challenge}&nome=${encodeURIComponent('iPhone di Nat\u0007')}`
	// the confirm page posts its form; only then the code goes to the app
	const confirm = async (res: Response, site = 'same-origin') => {
		const pending = (await res.text()).match(/name="code" value="([^"]+)"/)![1]!
		return fetch(`${base}/auth/app/conferma`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': site }, body: `code=${pending}` })
	}
	const codeOf = (res: Response) => new URL(res.headers.get('location')!).searchParams.get('code')!
	const token = (body: unknown) => fetch(`${base}/auth/app/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

	const out = await login({ email: 'fuori2@e.invalid', preferred_username: 'fuori2', groups: ['altro'] }, from)
	assert.equal(out.status, 403, 'no music group, no code')

	const asked = await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from)
	assert.equal(asked.status, 200, 'never silent: a page asks first')
	assert.equal(cookieOf(asked), '', 'no browser session for the app')
	const pendingPage = await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from)
	const pending = (await pendingPage.clone().text()).match(/name="code" value="([^"]+)"/)![1]!
	assert.equal((await token({ code: pending, verifier })).status, 400, 'an unconfirmed code buys nothing')
	assert.equal((await confirm(await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from), 'cross-site')).status, 400, 'confirm only from this site')
	const first = await confirm(await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from))
	assert.match(first.headers.get('location')!, /^ygmusic:\/\/login\?code=/)
	const code = codeOf(first)
	assert.equal((await token({ code, verifier: 'w'.repeat(43) })).status, 400, 'wrong verifier')
	assert.equal((await token({ code, verifier })).status, 400, 'a code is used once, even after a wrong try')
	assert.equal(listAppPasswords(getUser('nat')!.id).length, 0)

	const again = async () => token({ code: codeOf(await confirm(await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from))), verifier })
	assert.equal((await again()).status, 200)
	const ok = await again()
	assert.equal(ok.status, 200)
	assert.equal(ok.headers.get('cache-control'), 'no-store')
	const { username, password } = (await ok.json()) as { username: string; password: string }
	assert.equal(username, 'nat')
	assert.deepEqual(listAppPasswords(getUser('nat')!.id).map((p) => p.label), ['yG Music · iPhone di Nat'], 'logging in again replaces the device\'s password')

	// that password opens /app/api and /rest with plain Subsonic token + salt, no cookie
	const s = 'sale1'
	const t = createHash('md5').update(password + s).digest('hex')
	const io = await get(`/app/api/io?u=nat&t=${t}&s=${s}`)
	assert.equal(io.status, 200)
	assert.equal(((await io.json()) as { username: string }).username, 'nat')
	assert.equal((await get(`/app/api/io?u=nat&t=${'0'.repeat(32)}&s=${s}`)).status, 401, 'wrong token')
	assert.equal((await get('/app/api/io?u=nat')).status, 401, 'no credentials')

	// renamed on authentik while a code waits, and the name goes to someone else: the code stays theirs
	const id = getUser('nat')!.id
	const waiting = codeOf(await confirm(await login({ email: 'nat@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] }, from)))
	await login({ email: 'nat@e.invalid', preferred_username: 'natalia', groups: ['svc-musica'] })
	await login({ email: 'vittima@e.invalid', preferred_username: 'nat', groups: ['svc-musica'] })
	assert.equal(getUser('natalia')!.id, id)
	assert.equal(((await (await token({ code: waiting, verifier })).json()) as { username: string }).username, 'natalia')
	assert.equal(listAppPasswords(getUser('nat')!.id).length, 0)

	// out of the music group while a code waits: the code gives nothing, and what is open closes
	const late = codeOf(await confirm(await login({ email: 'nat@e.invalid', preferred_username: 'natalia', groups: ['svc-musica'] }, from)))
	const browser = cookieOf(await login({ email: 'nat@e.invalid', preferred_username: 'natalia', groups: ['svc-musica'] }))
	const stream = await get('/app/api/connect?device=a&name=A', { cookie: browser, 'sec-fetch-site': 'same-origin' })
	assert.equal(stream.status, 200)
	const sync = await fetch(`${base}/portale/sincronizza`, { method: 'POST', headers: { authorization: `Bearer ${'p'.repeat(40)}`, 'content-type': 'application/json' }, body: '{"emails":["vittima@e.invalid"]}' })
	assert.equal(sync.status, 200)
	await stream.text() // ends only if the server closes it
	assert.equal((await token({ code: late, verifier })).status, 400)
	assert.equal(listAppPasswords(id).length, 0)
})

test('native app: the callback loaded twice shows the same confirm page, not an error', async () => {
	const verifier = 'x'.repeat(50)
	const challenge = createHash('sha256').update(verifier).digest('base64url')
	const start = await get(`/auth/login?app=${challenge}&nome=iPhone`)
	const state = new URL(start.headers.get('location')!).searchParams.get('state')!
	const nonce = new URL(start.headers.get('location')!).searchParams.get('nonce')!
	claims = { iss: issuer, aud: 'web', exp: Math.floor(Date.now() / 1000) + 60, nonce, sub: 'x', email: 'twice@e.invalid', preferred_username: 'twice', groups: ['svc-musica'] }
	const cb = () => get(`/auth/callback?code=buono&state=${state}`, { cookie: cookieOf(start) })
	const first = await cb()
	claims = {} // authentik's code is spent: a second exchange would fail
	const second = await cb()
	assert.equal(second.status, 200)
	const value = (html: string) => html.match(/name="code" value="([^"]+)"/)![1]
	assert.equal(value(await second.text()), value(await first.text()))
})

test('native app: a login without a valid challenge stays a browser login', async () => {
	const res = await login({ email: 'nat2@e.invalid', preferred_username: 'nat2', groups: ['svc-musica'] }, '/auth/login?app=corto')
	assert.equal(res.headers.get('location'), '/app/')
})
