import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArtistPage, parseKworb, titleKey } from './spotify.ts'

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
