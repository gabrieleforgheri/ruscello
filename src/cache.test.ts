import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, utimesSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb, setSetting } from './db.ts'
import { writeFileSync } from 'node:fs'
import { acquire, find, initCache, paths, release, stats, sweep, token } from './cache.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-cache-'))
initDb(dir)
initCache(dir)

const Q = 'mp3_320'
const put = async (id: string, bytes = 1024) => {
	const { final } = paths(id, Q, 'mp3')
	writeFileSync(final, Buffer.alloc(bytes))
	return find(id, Q)!
}
const age = (id: string, minutes: number) => {
	const when = new Date(Date.now() - minutes * 60_000)
	utimesSync(find(id, Q)!.path, when, when)
}
const key = (id: string) => token(id, Q)

test('senza scadenza a tempo la traccia resta finche c e spazio', async () => {
	setSetting('cacheTtlMinutes', '0')
	setSetting('cacheMaxMb', '512')
	const file = await put('aaa')
	age('aaa', 60 * 24 * 30)
	sweep()
	assert.ok(existsSync(file.path))
})

test('con una scadenza impostata la traccia sparisce da sola', async () => {
	setSetting('cacheTtlMinutes', '60')
	const file = await put('ccc')
	sweep()
	assert.ok(existsSync(file.path), 'non ancora scaduta')
	age('ccc', 61)
	sweep()
	assert.equal(existsSync(file.path), false, 'scaduta')
})

test('sopra il tetto si butta la piu vecchia', async () => {
	setSetting('cacheTtlMinutes', '0')
	setSetting('cacheMaxMb', '1')
	const vecchia = await put('eee', 700 * 1024)
	age('eee', 10)
	const nuova = await put('fff', 700 * 1024)
	sweep()
	assert.equal(existsSync(vecchia.path), false)
	assert.ok(existsSync(nuova.path))
	assert.equal(stats().files, 1)
})

test('per fare spazio si sceglie una vittima diversa da quella in ascolto', async () => {
	setSetting('cacheTtlMinutes', '0')
	setSetting('cacheMaxMb', '1')

	// la piu' vecchia sarebbe la prima a cadere, ma un client ci sta leggendo
	const inAscolto = await put('hhh', 900 * 1024)
	acquire(key('hhh'))
	age('hhh', 99)
	const altra = await put('iii', 900 * 1024)
	sweep()
	assert.ok(existsSync(inAscolto.path), 'il client sta leggendo da questo file')
	assert.equal(existsSync(altra.path), false, 'sopra il tetto qualcosa deve cadere')

	// finito l'ascolto torna una vittima come le altre
	release(key('hhh'))
	const nuova = await put('jjj', 900 * 1024)
	sweep()
	assert.equal(existsSync(inAscolto.path), false)
	assert.ok(existsSync(nuova.path))
})

test('le letture di metadati non rinviano la scadenza', async () => {
	setSetting('cacheTtlMinutes', '60')
	setSetting('cacheMaxMb', '512')
	const file = await put('ggg')
	age('ggg', 61)
	find('ggg', Q) // senza touch, come fa la costruzione dei metadati
	sweep()
	assert.equal(existsSync(file.path), false)
})

test('at startup the downloads left halfway by a dirty exit go away', () => {
	const { tmp } = paths('mezzo', Q, 'mp3')
	writeFileSync(tmp, 'x')
	initCache(dir)
	assert.ok(!existsSync(tmp))
})
