import { test } from 'node:test'
import assert from 'node:assert/strict'
import { norm, popularity, rank, textScore } from './rank.ts'

test('norm toglie accenti e punteggiatura', () => {
	assert.equal(norm('Beyoncé - Déjà Vu!'), 'beyonce deja vu')
})

test('textScore: esatto vince, una parola intera batte un pezzo di parola', () => {
	assert.equal(textScore('igor', 'IGOR'), 1)
	assert.ok(textScore('salad', 'Potato Salad') > textScore('pota', 'Potato Salad'))
	assert.ok(textScore('salad', 'Potato Salad') > textScore('potato fries', 'Potato Salad'))
	assert.equal(textScore('zzz', 'Potato Salad'), 0)
})

test('un refuso resta quasi un aggancio esatto', () => {
	// senza questo, "radiohed" perdeva contro un brano-esca intitolato come il refuso
	assert.ok(textScore('radiohed', 'Radiohead') > 0.75)
	assert.ok(textScore('radiohed', 'Radiohead') < textScore('radiohead', 'Radiohead'))
	// stesso suono, grafia diversa
	assert.ok(textScore('fonk', 'phonk') > 0.9)
	assert.ok(textScore('thazup', 'thasup') > 0.9)
	// due parole diverse restano diverse
	assert.equal(textScore('rock', 'jazz'), 0)
	assert.equal(textScore('sun', 'son'), 0, 'tre lettere: nessun refuso ammesso')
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
