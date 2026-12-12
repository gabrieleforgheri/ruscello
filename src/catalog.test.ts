import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb, setSetting } from './db.ts'
import {
	cached,
	collapseEditions,
	dedupe,
	evidence,
	parseId,
	remember,
	search,
	songKey,
	spotifyLed,
	toDzPlaylist,
	toTrack,
	type CArtist,
	type CTrack
} from './catalog.ts'

test('gli id Subsonic portano dentro l id Deezer', () => {
	assert.deepEqual(parseId('tr-559711712'), { kind: 'track', deezerId: '559711712' })
	assert.deepEqual(parseId('al-97140952'), { kind: 'album', deezerId: '97140952' })
	assert.deepEqual(parseId('dp-11218372404'), { kind: 'playlist', deezerId: '11218372404' })
	assert.equal(parseId('pl-3'), undefined)
	assert.equal(parseId(''), undefined)
})

test('una playlist Deezer viaggia come album, col curatore al posto dell artista', () => {
	// /search/playlist non ha ne' `creator` ne' `fans`: il curatore sta in `user`
	const p = toDzPlaylist({
		id: 11218372404,
		title: 'phonk france 2026',
		nb_tracks: 243,
		user: { id: 16867197, name: 'Filtr France' },
		picture_xl: 'https://cdn-images.dzcdn.net/images/playlist/abc/1000x1000-000000-80-0-0.jpg'
	})
	assert.equal(p.id, 'dp-11218372404')
	assert.equal(p.kind, 'album') // e' questo che la rende sfogliabile ovunque
	assert.equal(p.artist, 'Filtr France')
	assert.equal(p.trackCount, 243)
	assert.ok(p.cover?.includes('playlist/abc'))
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

test('un dato parziale non cancella quello completo gia\' in cache', () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-catalog-')))
	remember({ id: 'ar-412', kind: 'artist', deezerId: '412', name: 'Queen', cover: 'https://x/q.jpg', albumCount: 83 })
	// come arriva un artista dedotto da una traccia: solo id e nome
	remember({ id: 'ar-412', kind: 'artist', deezerId: '412', name: 'Queen' })
	const hit = cached<CArtist>('ar-412')!
	assert.equal(hit.cover, 'https://x/q.jpg')
	assert.equal(hit.albumCount, 83)
})

test('una ricerca superata non consuma quota: nessuna chiamata a Deezer', async () => {
	const realFetch = globalThis.fetch
	let calls = 0
	globalThis.fetch = (async () => {
		calls++
		throw new Error('non doveva chiamare Deezer')
	}) as typeof fetch
	try {
		const ctl = new AbortController()
		ctl.abort()
		await assert.rejects(search('una query mai cercata prima', {}, ctl.signal))
		assert.equal(calls, 0)
	} finally {
		globalThis.fetch = realFetch
	}
})

test('una pagina HTML di Deezer al posto del JSON si riprova, non fa cadere la ricerca', async () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-catalog-')))
	setSetting('deezerRetryDelayMs', '0')
	const realFetch = globalThis.fetch
	let calls = 0
	globalThis.fetch = (async () => {
		// la prima risposta e' quella del CDN quando si supera il limite
		if (calls++ === 0) return new Response('<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD></HTML>', { status: 403 })
		return new Response(JSON.stringify({ data: [] }))
	}) as typeof fetch
	try {
		await search('una query html mai cercata', { artists: 0, albums: 0, playlists: 0, tracks: 1 })
		assert.ok(calls >= 2)
	} finally {
		globalThis.fetch = realFetch
	}
})

test('il titolo mostrato dice qual e la versione, ma la canzone resta una', () => {
	// `title_short` toglieva l'etichetta, e la versione natalizia dal vivo si
	// presentava come l'originale
	const live = toTrack({
		id: 1,
		title: 'Pensare Male (An Intimate Performance)',
		title_short: 'Pensare Male',
		artist: { id: 9, name: 'ELODIE' },
		album: { id: 7, title: 'This Is Elodie (X Christmas)' }
	})
	assert.equal(live.title, 'Pensare Male (An Intimate Performance)')
	assert.equal(songKey(live), songKey({ artist: 'ELODIE', title: 'Pensare Male' }))
	assert.notEqual(songKey(live), songKey({ artist: 'The Kolors', title: 'Pensare Male' }))
})

test('le edizioni della stessa canzone collassano su quella nuda, con la popolarita migliore', () => {
	const einaudi = (title: string, popularity: number): CTrack =>
		toTrack({ id: popularity, title, rank: popularity, artist: { id: 1, name: 'Ludovico Einaudi' }, album: { id: 2, title: 'Le Onde' } })
	const out = collapseEditions([
		einaudi('Nuvole Bianche (Reimagined by Mercan Dede)', 405130),
		einaudi('Nuvole Bianche', 255132),
		einaudi('Nuvole Bianche (Live at the Royal Albert Hall)', 389487)
	])
	assert.equal(out.length, 1)
	assert.equal(out[0]!.title, 'Nuvole Bianche')
	// la canzone e' una: la fetta piu' ascoltata la misura meglio di quella nuda
	assert.equal(out[0]!.popularity, 405130)
})

test('Spotify leads the tracks: same song despite feat. and version labels, the rest after', async () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-spotify-led-')))
	setSetting('spotifySearchFetch', '0')
	const t = (id: string, artist: string, title: string) => ({ id: `tr-${id}`, kind: 'track', deezerId: id, title, artist, artistId: 'ar-1', album: 'A', albumId: 'al-1', duration: 200 }) as CTrack
	const dz = { artists: [], albums: [], playlists: [], theme: false, tracks: [t('1', 'Sfera Ebbasta', '800 cv'), t('2', 'Sfera Ebbasta', 'Victory Lap'), t('3', 'The Kolors', 'Pensare Male')] }
	const sp = { tracks: [{ title: 'Pensare Male (con Elodie)', artist: 'The Kolors' }, { title: 'Victory Lap (feat. Shiva, Geolier)', artist: 'Sfera Ebbasta' }, { title: 'Victory Lap - Live', artist: 'Sfera Ebbasta' }, { title: 'Non esiste', artist: 'Nessuno' }] }
	assert.deepEqual((await spotifyLed(sp, dz, {})).tracks.map((x) => x.deezerId), ['3', '2', '1'])
	const lyric = { tracks: [{ title: '800 cv', artist: 'Sfera Ebbasta', lyrics: true }, ...sp.tracks] }
	const led = await spotifyLed(lyric, dz, {})
	assert.deepEqual(led.tracks.map((x) => x.deezerId), ['1', '3', '2'], "Spotify's order, lyrics matches included")
	assert.deepEqual(led.lyricMatches, ['tr-1'])
	assert.deepEqual((await spotifyLed(sp, { ...dz, theme: true }, {})).tracks.map((x) => x.deezerId), ['1', '2', '3'], 'a genre keeps its playlist order')
})
