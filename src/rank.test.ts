import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseTitle, explains, norm, popularity, rank, textScore } from './rank.ts'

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

test('un risultato conta solo se spiega la maggior parte della query', () => {
	// Deezer risponde con cio' che contiene anche una sola parola
	assert.ok(explains('scuola thasup', 'scuol4 thasup 23 6451'))
	assert.ok(!explains('scuola thasup', 'Pierre de la Rue: Missa de Sancta Anna Schola Discantus'))
	assert.ok(!explains('scuola thasup', 'THat Part Schoolboy Q Blank Face LP'))
	// refusi, trattini e parole in piu' nel titolo restano ammessi
	assert.ok(explains('red hot chilli pepers', 'Red Hot Chili Peppers'))
	assert.ok(explains('lo-fi', 'lofi hip-hop'))
	assert.ok(explains('dephe mode', 'Depeche Mode'))
	assert.ok(explains('queen bohemian rhapsody', 'Bohemian Rhapsody Queen A Night at the Opera'))
})

test('il titolo senza etichetta di versione e la stessa canzone', () => {
	assert.equal(baseTitle('Pensare Male (An Intimate Performance)'), 'pensare male')
	assert.equal(baseTitle('Pensare Male (Live @ San Siro 2025)'), 'pensare male')
	assert.equal(baseTitle('Hey Jude [Remastered 2015]'), 'hey jude')
	assert.equal(baseTitle('Pensare Male'), 'pensare male')
	// un titolo tutto fra parentesi resta se stesso, non diventa vuoto
	assert.equal(baseTitle('(Sittin\' On) The Dock of the Bay'), 'sittin on the dock of the bay')
})
