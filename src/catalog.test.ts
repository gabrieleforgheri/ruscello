import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dedupe, evidence, parseId, toTrack } from './catalog.ts'

test('gli id Subsonic portano dentro l id Deezer', () => {
	assert.deepEqual(parseId('tr-559711712'), { kind: 'track', deezerId: '559711712' })
	assert.deepEqual(parseId('al-97140952'), { kind: 'album', deezerId: '97140952' })
	assert.equal(parseId('pl-3'), undefined)
	assert.equal(parseId(''), undefined)
})

test('dedupe tiene un solo elemento per chiave, quello col peso maggiore', () => {
	const out = dedupe(
		[
			{ k: 'creep', pop: 750300 },
			{ k: 'creep', pop: 978547 },
			{ k: 'altro', pop: 1 }
		],
		(x) => x.k,
		(x) => x.pop
	)
	assert.equal(out.length, 2)
	assert.equal(out.find((x) => x.k === 'creep')!.pop, 978547)
})

test('l evidenza segue la posizione della traccia, non la sua popolarita', () => {
	// il primo posto deve battere un omonimo esatto e molto seguito (~0,97),
	// altrimenti "bohemian rhapsody" restituisce il gruppo omonimo e non Queen
	assert.equal(evidence(0), 1)
	assert.ok(evidence(0) > 0.97)
	assert.ok(evidence(1) < evidence(0))
	assert.ok(evidence(19) < evidence(5))
	assert.ok(evidence(500) >= 0.65, 'non scende mai sotto il pavimento')
})

test('una traccia di ricerca porta gia gli id di album e artista', () => {
	const track = toTrack({
		id: 3135553,
		title: 'One More Time',
		duration: 320,
		rank: 900000,
		artist: { id: 27, name: 'Daft Punk' },
		album: { id: 302127, title: 'Discovery', md5_image: 'abc' }
	})
	assert.equal(track.id, 'tr-3135553')
	assert.equal(track.artistId, 'ar-27')
	assert.equal(track.albumId, 'al-302127')
	assert.ok(track.cover?.includes('abc'))
})
