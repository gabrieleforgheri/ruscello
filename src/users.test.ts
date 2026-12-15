import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createAppPassword, createUser, deleteUser, getDb, getSetting, getUser, initDb, setSetting } from './db.ts'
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
