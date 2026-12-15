import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetch } from 'undici'
import { initDb, setSetting } from './db.ts'
import { mayRotate, proxy, trafficKind, Uscita } from './uscita.ts'

test('Deezer requests are counted by kind, ids folded', () => {
	const kind = (u: string) => trafficKind(new URL(u))
	assert.equal(kind('https://api.deezer.com/artist/27/top?limit=50'), 'api /artist/:id/top')
	assert.equal(kind('https://api.deezer.com/search/track?q=x'), 'api /search/track')
	assert.equal(kind('https://api.deezer.com/track/isrc:GBAYE0601498'), 'api /track/:id')
	assert.equal(kind('https://api.deezer.com/track/isrc:ABCDEFGHIJKL'), 'api /track/:id')
	assert.equal(kind('https://www.deezer.com/ajax/gw-light.php?method=song.getData&input=3'), 'gw song.getData')
	assert.equal(kind('https://cdnt-stream.dzcdn.net/api/1/1/2/3'), 'audio')
	assert.equal(kind('https://e-cdns-images.dzcdn.net/images/cover/x/1000x1000.jpg'), 'immagini')
	assert.equal(kind('https://media.deezer.com/v1/get_url'), 'media.deezer.com')
	assert.equal(kind('https://api.spotify.com/v1/x'), undefined)
	assert.equal(kind('https://evil-deezer.com/'), undefined)
})

test('VPN server changes respect the pause and the hourly cap', () => {
	const min = 60_000
	assert.equal(mayRotate([], 0, 2 * min, 6), true)
	assert.equal(mayRotate([0], 1 * min, 2 * min, 6), false, 'too soon after the last change')
	assert.equal(mayRotate([0], 2 * min, 2 * min, 6), true)
	const hour = [0, 10, 20, 30, 40, 50].map((m) => m * min)
	assert.equal(mayRotate(hour, 55 * min, 2 * min, 6), false, 'six in the last hour')
	assert.equal(mayRotate(hour, 61 * min, 2 * min, 6), true, 'the first one left the hour')
	assert.equal(mayRotate([], 0, 2 * min, 0), false, '0 = never')
})

test('a server or a VPN that never answers does not hang the request', async () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-uscita-')))
	setSetting('outgoingTimeoutSeconds', '1')
	const mute = createServer(() => {}) // accepts and says nothing
	await new Promise<void>((r) => mute.listen(0, '127.0.0.1', r))
	const url = `http://127.0.0.1:${(mute.address() as AddressInfo).port}`
	const t0 = Date.now()
	await Promise.all([
		assert.rejects(fetch(url, { dispatcher: new Uscita() })),
		assert.rejects(fetch('https://www.deezer.invalid/', { dispatcher: proxy(url) }))
	])
	assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`)
	mute.close()
})
