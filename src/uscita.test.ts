import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trafficKind } from './uscita.ts'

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
