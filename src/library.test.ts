import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb } from './db.ts'
import { genreCounts, rememberAll, type CTrack } from './catalog.ts'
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
