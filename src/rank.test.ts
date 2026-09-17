import { test } from 'node:test'
import assert from 'node:assert/strict'
import { norm, popularity, rank, textScore } from './rank.ts'

test('norm toglie accenti e punteggiatura', () => {
	assert.equal(norm('Beyoncé - Déjà Vu!'), 'beyonce deja vu')
})

test('textScore premia esatto > prefisso > contenuto > token', () => {
	assert.equal(textScore('igor', 'IGOR'), 1)
	assert.ok(textScore('pota', 'Potato Salad') > textScore('salad', 'Potato Salad'))
	assert.ok(textScore('salad', 'Potato Salad') > textScore('potato fries', 'Potato Salad'))
	assert.equal(textScore('zzz', 'Potato Salad'), 0)
})

test('la popolarita e monotona e limitata a 1', () => {
	assert.ok(popularity(1000) < popularity(500000))
	assert.ok(popularity(1e9) <= 1)
	assert.equal(popularity(0), 0)
})

test('"artista titolo" fa vincere la traccia giusta anche se meno popolare', () => {
	const out = rank('tyler potato salad', [
		{ title: 'Potato Song', artist: 'Someone Else', popularity: 900000 },
		{ title: 'Potato Salad', artist: 'Tyler, The Creator', popularity: 570000 }
	])
	assert.equal(out[0]!.title, 'Potato Salad')
})

test('a parita di testo vince il piu popolare', () => {
	const out = rank('hello', [
		{ title: 'Hello', artist: 'Sconosciuto', popularity: 10 },
		{ title: 'Hello', artist: 'Adele', popularity: 900000 }
	])
	assert.equal(out[0]!.artist, 'Adele')
})
