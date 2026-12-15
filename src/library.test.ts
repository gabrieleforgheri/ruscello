import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, getSetting, initDb, setSetting } from './db.ts'
import { cached, genreCounts, pruneEntities, rememberAll, type CTrack } from './catalog.ts'
import * as library from './library.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-library-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

const track = (n: number) => ({ kind: 'track', id: `tr-${n}`, deezerId: String(n), name: `Song ${n}`, title: `Song ${n}`, artist: 'A', artistId: `ar-${n % 2}`, album: 'B', albumId: `al-${n % 3}`, duration: 200, genre: 'Pop' }) as unknown as CTrack

test('the library queries go from the user to the songs, never through the whole catalogue', async () => {
	const user = createUser('lib', 'a-password', false)
	rememberAll([1, 2, 3, 4].map(track))
	const db = getDb()
	for (const n of [1, 2]) db.prepare('INSERT INTO plays (user_id, entity_id, play_count, last_played) VALUES (?, ?, ?, ?)').run(user.id, `tr-${n}`, n, n * 10)

	const asked: string[] = []
	const prepare = db.prepare
	const realFetch = globalThis.fetch
	db.prepare = ((sql: string) => (asked.push(sql), prepare.call(db, sql))) as typeof db.prepare
	globalThis.fetch = (async () => Response.json({ data: [{ id: 132, name: 'Pop' }] })) as typeof fetch
	try {
		assert.deepEqual(library.libraryAlbumIds(user.id).sort(), ['al-1', 'al-2'])
		assert.deepEqual(library.libraryArtistIds(user.id).sort(), ['ar-0', 'ar-1'])
		assert.deepEqual(library.playStatsBy(user.id, 'albumId').get('al-2'), { count: 2, last: 20 })
		assert.equal((await genreCounts())[0]!.songCount, 4)
	} finally {
		db.prepare = prepare
		globalThis.fetch = realFetch
	}

	// synchronous database: a walk over every song stops the music for everyone (15/12/2026, 5 s a Home)
	const onEntities = asked.filter((sql) => sql.includes('json_extract'))
	assert.equal(onEntities.length, 4)
	for (const sql of onEntities) {
		const named = sql.includes(':uid')
		const explain = db.prepare(`EXPLAIN QUERY PLAN ${sql}`)
		const plan = (named ? explain.all({ uid: user.id }) : sql.includes('?') ? explain.all(user.id) : explain.all()) as { detail: string }[]
		for (const { detail } of plan) assert.doesNotMatch(detail, /entities_kind|SCAN (e|entities)$/, `${detail}\n${sql}`)
	}
})

test('the saved catalogue lets go only of what nobody uses', async () => {
	const db = getDb()
	const user = createUser('pulizia', 'a-password', false)
	const song = (n: number) => ({ ...track(n), albumId: `al-${n}`, artistId: `ar-${n}`, artists: [{ id: `ar-${n}`, name: 'A' }, { id: `ar-${n + 1000}`, name: 'Feat' }] }) as CTrack
	const ids = [501, 502, 503, 504, 505, 506, 507, 508, 510, 511, 512]
	rememberAll(ids.map(song))
	rememberAll([{ kind: 'artist', id: 'ar-1501', deezerId: '1501', name: 'Feat' }, { kind: 'album', id: 'dp-9', deezerId: '9', name: 'Lista', artist: '', artistId: '' }])
	db.exec('UPDATE entities SET updated_at = 0')
	rememberAll([song(508)]) // just seen
	db.prepare("INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, 'tr-501', 1, 'stream')").run(user.id)
	db.prepare("INSERT INTO stars (user_id, entity_id, created_at) VALUES (?, 'al-502', 1), (?, 'dp-9', 1)").run(user.id, user.id)
	db.prepare("INSERT INTO playlist_tracks (playlist_id, pos, entity_id) VALUES (1, 0, 'tr-503')").run()
	setSetting(`playqueue:${user.id}`, JSON.stringify({ ids: ['tr-504'] }))
	db.prepare("INSERT INTO charts (code, built_at, tracks) VALUES ('it', 1, '[\"tr-505\"]')").run()

	db.prepare("INSERT INTO spotify_tracks (spotify_id, deezer_id, checked_at) VALUES ('s', 'tr-511', 1), ('t', NULL, 1)").run()
	db.prepare("INSERT INTO hidden (user_id, context_id, entity_id, created_at) VALUES (?, 'salta:al-512', 'tr-1', 1)").run(user.id)
	setSetting('entitiesKeepDays', '0')
	assert.equal(await pruneEntities(), 0, '0 = never')
	setSetting('entitiesKeepDays', '60')
	const running = pruneEntities(Date.now(), 1)
	// while it runs: a song starred, and a new one on an old album
	db.prepare("INSERT INTO stars (user_id, entity_id, created_at) VALUES (?, 'tr-506', 1)").run(user.id)
	rememberAll([{ ...song(509), albumId: 'al-507' }])
	assert.ok((await running) > 0)

	const there = (id: string) => !!cached(id, true)
	for (const n of [501, 503, 504, 505, 506, 508]) for (const id of [`tr-${n}`, `al-${n}`, `ar-${n}`]) assert.ok(there(id), id)
	for (const id of ['al-502', 'ar-502', 'ar-1501', 'dp-9', 'tr-509', 'al-507', 'ar-507', 'tr-511', 'al-512']) assert.ok(there(id), id)
	for (const id of ['tr-502', 'tr-507', 'tr-510', 'al-510', 'ar-510']) assert.ok(!there(id), id)
	assert.ok(JSON.parse(getSetting('entitiesPruned')!).removed > 0)
})
