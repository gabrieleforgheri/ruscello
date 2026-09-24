import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb } from './db.ts'
import { remember, type CTrack } from './catalog.ts'
import { playStatsBy, recordPlay, star } from './library.ts'
import { seedArtists } from './home.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-home-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)
const user = createUser('casa', 'segreta', false)

const track = (n: number, albumId: string, artistId: string): CTrack => ({
	id: `tr-${n}`, kind: 'track', deezerId: String(n), title: `Brano ${n}`,
	artist: artistId, artistId, album: albumId, albumId, duration: 200
})
for (const t of [track(1, 'al-1', 'ar-1'), track(2, 'al-1', 'ar-1'), track(3, 'al-2', 'ar-2'), track(4, 'al-3', 'ar-3')]) remember(t)
const at = (id: string, when: number) => getDb().prepare('UPDATE plays SET last_played = ? WHERE user_id = ? AND entity_id = ?').run(when, user.id, id)

test('gli ascolti si sommano per album e per artista (plays e\' per brano)', () => {
	recordPlay(user.id, 'tr-1')
	recordPlay(user.id, 'tr-2')
	recordPlay(user.id, 'tr-2')
	recordPlay(user.id, 'tr-3')
	at('tr-1', 100); at('tr-2', 200); at('tr-3', 300)
	const albums = playStatsBy(user.id, 'albumId')
	assert.deepEqual(albums.get('al-1'), { count: 3, last: 200 })
	assert.deepEqual(albums.get('al-2'), { count: 1, last: 300 })
	assert.equal(albums.has('tr-1'), false)
	assert.deepEqual(playStatsBy(user.id, 'artistId').get('ar-1'), { count: 3, last: 200 })
})

test('i semi dei consigli: prima quelli dell\'app, poi gli ascolti recenti, poi i preferiti', () => {
	star(user.id, 'tr-4')
	assert.deepEqual(seedArtists(user.id, []), ['ar-2', 'ar-1', 'ar-3'])
	assert.deepEqual(seedArtists(user.id, ['ar-9', 'non-un-artista']), ['ar-9', 'ar-2', 'ar-1'])
})
