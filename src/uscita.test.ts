import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mayRotate, trafficKind } from './uscita.ts'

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
