import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { createAppPassword, createUser, deleteUser, getDb, getSetting, getUser, getUserPref, initDb, setSetting, setUserEmail, setUserPref } from './db.ts'
import { portaleRouter, userForIdentity } from './portale.ts'
import * as connect from './connect.ts'
import * as jam from './jam.ts'
import * as listens from './listens.ts'
import type { CTrack } from './catalog.ts'
import * as playlists from './playlists.ts'
import { coverFile, initCovers, saveCover } from './covers.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-users-'))
initSecrets(dir)
initDb(dir)
initCovers(dir)

test('a deleted user leaves nothing behind, and their id is never used again', () => {
	const db = getDb()
	const stays = createUser('resta', 'x', true)
	const gone = createUser('via', 'x', false)
	for (const u of [stays, gone]) {
		createAppPassword(u.id, 'iPhone')
		db.prepare('INSERT INTO web_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, 0, 0)').run(`t${u.id}`, u.id)
		db.prepare("INSERT INTO playlists (id, user_id, name, created_at, changed_at) VALUES (?, ?, 'p', 0, 0)").run(u.id, u.id)
		db.prepare("INSERT INTO playlist_tracks (playlist_id, pos, entity_id) VALUES (?, 0, 'tr-1')").run(u.id)
		setSetting(`playqueue:${u.id}`, '{}')
		saveCover(u.id, Buffer.from('x'))
	}
	db.prepare('INSERT INTO blends (owner, guest, created_at) VALUES (?, ?, 0)').run(stays.id, gone.id)

	deleteUser(gone.id)
	const count = (q: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${q}`).get() as { n: number }).n
	// every table with a user_id, so that one added later is not forgotten
	const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
		.map((t) => t.name)
		.filter((t) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === 'user_id'))
	assert.ok(tables.length >= 9, tables.join())
	for (const t of tables) assert.equal(count(`${t} WHERE user_id = ${gone.id}`), 0, t)
	assert.equal(count('blends'), 0)
	assert.equal(count(`settings WHERE key = 'playqueue:${gone.id}'`), 0)
	assert.ok(!existsSync(coverFile(gone.id)))

	// the other user keeps everything
	for (const t of ['app_passwords', 'web_sessions', 'playlists']) assert.equal(count(t), 1, t)
	assert.equal(count('playlist_tracks'), 1)
	assert.ok(existsSync(coverFile(stays.id)))

	assert.equal(createUser('nuovo', 'x', false).id, gone.id + 1)

	assert.equal(getSetting(`playqueue:${gone.id}`), '')

	// also after a restart, and after deleting nobody
	deleteUser(gone.id + 1)
	deleteUser(NaN)
	initDb(dir)
	assert.equal(createUser('altro', 'x', false).id, gone.id + 2)

	// a database from before ids were counted: whoever was deleted from it is unknown
	getDb().exec("DELETE FROM settings WHERE key = 'lastId:users'")
	initDb(dir)
	assert.ok(createUser('dopo', 'x', false).id > gone.id + 1000)
})

test('the share link of a deleted playlist never opens the next one', () => {
	const user = getUser('resta')!
	const id = playlists.create(user, 'prima', [])
	playlists.remove(id, user)
	assert.notEqual(playlists.create(user, 'dopo', []), id)
})

test('a user has the name they have on authentik, the built-in admin keeps its own', () => {
	const old = createUser('federico', 'x', true)
	setUserEmail(old.id, 'f@e.invalid')
	assert.equal(userForIdentity('f@e.invalid', 'federicob').username, 'federico', 'not from the portal: its name can be old')
	const now = userForIdentity('F@e.invalid', 'federicob', true)
	assert.deepEqual([now.id, now.username, now.is_admin], [old.id, 'federicob', 1])
	assert.equal(getUser('federicob')?.id, old.id)
	assert.equal(getUser('federico'), undefined)
	assert.equal(userForIdentity('f@e.invalid', '', true).username, 'federicob', 'no name, no change')
	assert.equal(userForIdentity('f@e.invalid', 'resta', true).username, 'federicob', 'the name of another user stays theirs')
	const admin = createUser('admin', 'x', true)
	setUserEmail(admin.id, 'ak@e.invalid')
	assert.equal(userForIdentity('ak@e.invalid', 'akadmin', true).username, 'admin')
})

test('what was still running when a user was deleted writes nothing', () => {
	const gone = createUser('inascolto', 'x', false)
	const song = { id: 'tr-1', kind: 'track', title: 'T', artist: 'A', duration: 100 } as unknown as CTrack
	const start = Date.now()
	listens.announced(gone, song, 'app', undefined, start)
	deleteUser(gone.id)
	listens.reported(gone, song, 90_000, 'stopped', 'app', undefined, start + 90_000)
	listens.recordListen(gone.id, 'tr-1', start, 'stream')
	setUserPref(gone.id, 'wrapped:2026', '{}')
	assert.throws(() => playlists.create(gone, 'importata', ['tr-1']), /utente inesistente/)
	const rows = (t: string) => (getDb().prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).get(gone.id) as { n: number }).n
	for (const t of ['listens', 'plays', 'user_prefs', 'playlists']) assert.equal(rows(t), 0, t)
	assert.equal(getUserPref(gone.id, 'wrapped:2026'), undefined)
	listens.forget(gone.id)
	assert.deepEqual(listens.nowPlaying(start), [])
})

test('who loses access is let go from the Jam and from Connect', async () => {
	const [host, friend] = ['ospite1', 'amico1'].map((n) => createUser(n, 'x', false)) as [ReturnType<typeof createUser>, ReturnType<typeof createUser>]
	const app = express()
	app.use(express.json(), (req, _res, next) => ((req.user = [host, friend].find((u) => u.id === Number(req.get('x-user')))), next()))
	const api = express.Router()
	jam.memberRoutes(api, async () => [])
	app.use(api, connect.connectRouter())
	const server = app.listen(0)
	try {
		const call = (path: string, who: { id: number }, method = 'GET', body?: unknown) =>
			fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${path}`, { method, headers: { 'x-user': String(who.id), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
		const { id } = (await (await call('/jam', host, 'POST', {})).json()) as { id: string }
		await call(`/jam/${id}/entra`, friend, 'POST', { mode: 'remote' })
		const inJam = await call(`/jam/${id}/eventi`, friend)
		const device = await call('/connect?device=a&name=A', friend)
		const other = await call('/connect?device=b&name=B', host)
		assert.deepEqual([inJam.status, device.status, other.status], [200, 200, 200])

		jam.disconnect(friend.id)
		connect.disconnect(friend.id)
		// text() ends only when the server closes the stream
		assert.match(await inJam.text(), /event: end/)
		await device.text()
		assert.equal(((await (await call(`/jam/${id}`, friend)).json()) as { mode: string | null }).mode, null)
		assert.equal((await call('/connect/sessione?device=b', host)).status, 200, 'the others stay')

		jam.disconnect(host.id)
		assert.equal((await call(`/jam/${id}`, friend)).status, 404, 'the Jam of a host who is gone ends')
	} finally {
		jam._reset()
		connect._reset()
		server.closeAllConnections()
		server.close()
	}
})

test('the portal exports and deletes a person, and never creates one', async () => {
	const token = 't'.repeat(32)
	const app = express()
	app.use('/portale', express.json(), portaleRouter(token)!)
	const server = app.listen(0)
	try {
		const call = (email: string, method = 'GET', bearer = token) =>
			fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/portale/user?email=${encodeURIComponent(email)}`, { method, headers: { authorization: `Bearer ${bearer}` } })
		const leaver = createUser('parte', 'secret-pw', false)
		setUserEmail(leaver.id, 'parte@e.invalid')
		const { password } = createAppPassword(leaver.id, 'iPhone') as { password: string }
		playlists.create(leaver, 'mia', ['tr-1'])
		const before = (getDb().prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n

		assert.equal((await call('parte@e.invalid', 'GET', 'x'.repeat(32))).status, 401)
		const unknown = await call('nessuno@e.invalid')
		assert.deepEqual([unknown.status, await unknown.json()], [404, { error: 'unknown user' }])
		assert.equal((await call('')).status, 404)
		const text = await (await call(' PARTE@e.invalid')).text()
		const data = JSON.parse(text)
		assert.deepEqual([data.account.username, data.playlists[0].name, data.playlists[0].tracks[0].id, data.app_passwords[0].label], ['parte', 'mia', 'tr-1', 'iPhone'])
		assert.ok(!text.includes(password) && !/password_enc|token_hash/.test(text), 'no secret in the file')
		assert.equal((getDb().prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, before)

		const admin = createUser('capo', 'x', true)
		setUserEmail(admin.id, 'capo@e.invalid')
		assert.equal((await call('capo@e.invalid', 'DELETE')).status, 403)
		assert.ok(getUser('capo'))
		assert.equal((await call('parte@e.invalid', 'DELETE')).status, 200)
		assert.equal(getUser('parte'), undefined)
		assert.equal((await call('parte@e.invalid', 'DELETE')).status, 404, 'asked again, it is simply gone')
	} finally {
		server.close()
	}
})
