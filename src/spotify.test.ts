import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canvasRequest, canvasUrl, parseArtistPage, parseKworb, titleKey, totp, totpKey } from './spotify.ts'

test('Spotify: ascoltatori e brani dallo stato iniziale della pagina artista', () => {
	const state = { entities: { items: { 'spotify:artist:A': { stats: { monthlyListeners: 4941393 }, discography: { topTracks: { items: [{ track: { name: 'Brivido', playcount: '167563344' } }] } } } } } }
	const html = `<script id="initialState" type="text/plain">${Buffer.from(JSON.stringify(state)).toString('base64')}</script>`
	assert.deepEqual(parseArtistPage(html, 'A'), { listeners: 4941393, tracks: [{ title: 'Brivido', plays: 167563344 }] })
	assert.deepEqual(parseArtistPage('<html></html>', 'A'), { tracks: [] })
})

test('kworb: titolo e ascolti, anche da ospite', () => {
	const html = `<tr><td class="text">Streams</td><td>5,472,385,010</td></tr>
<tr><td class="text"><div><a href="https://open.spotify.com/track/x" target="_blank">Brivido</a></div></td><td>167,205,980</td><td>58,170</td></tr>
<tr><td class="text"><div>* <a href="https://open.spotify.com/track/y" target="_blank">Gelosa (feat. Shiva &amp; Gu&#39;e)</a></div></td><td>155,844,990</td><td>37,651</td></tr>`
	assert.deepEqual(parseKworb(html), [{ title: 'Brivido', plays: 167205980 }, { title: "Gelosa (feat. Shiva & Gu'e)", plays: 155844990 }])
})

test('lo stesso brano su Spotify e su Deezer', () => {
	assert.equal(titleKey('Arricchiti feat. Guè'), titleKey('Arricchiti (feat. Guè)'))
	assert.equal(titleKey('MILANO TESTAROSSA (feat. Guè)'), titleKey('Milano Testarossa'))
	assert.equal(titleKey('Hotel California - 2013 Remaster'), titleKey('Hotel California'))
	assert.notEqual(titleKey('Brivido'), titleKey('Brividi'))
})

test('TOTP: il vettore della RFC 6238 (SHA1, t=59)', () => {
	assert.equal(totp(Buffer.from('12345678901234567890'), 59_000), '287082')
	assert.equal(totp(Buffer.from('12345678901234567890'), 1111111109_000), '081804')
})

test('Canvas: la richiesta protobuf e l\'URL nella risposta', () => {
	const uri = 'spotify:track:7ijBMRypP26HhCStJoIWdn'
	const one = Buffer.concat([Buffer.from([0x0a, 38, 0x0a, 36]), Buffer.from(uri)])
	assert.deepEqual(canvasRequest([uri]), one)
	assert.deepEqual(canvasRequest([uri, uri]), Buffer.concat([one, one]))
	const url = 'https://canvaz.scdn.co/upload/artist/A/video/e92d.cnvs.mp4'
	// id, url (campo 2), poi il track_uri (campo 5, tag 0x2a = "*")
	const body = Buffer.concat([Buffer.from([0x0a, 0x7f, 0x0a, 4]), Buffer.from('e92d'), Buffer.from([0x12, url.length]), Buffer.from(url), Buffer.from([0x2a, uri.length]), Buffer.from(uri)])
	assert.equal(canvasUrl(body), url)
	assert.equal(canvasUrl(Buffer.from([0x0a, 0x00])), undefined)
})

test('TOTP: la chiave dal segreto offuscato', () => {
	assert.equal(totpKey([9, 10]).toString(), '00')
})
