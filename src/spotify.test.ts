import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canvasRequest, canvasUrl, nameKey, parseArtistPage, parseCredits, parseKworb, parseSearch, parseVisuals, persistedHash, provenArtist, sameName, searchBundle, searchCover, titleKey, totp, totpKey } from './spotify.ts'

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

test('Canvas: the searchTracks hash from the web player bundles', () => {
	const main = 'a={4406:"xpui-routes-search",2706:"xpui-routes-recent-searches"};b={2706:"0badf00d",4406:"1a2b3c4d"}'
	assert.equal(searchBundle(main, 'https://cdn/x/'), 'https://cdn/x/xpui-routes-search.1a2b3c4d.js')
	assert.equal(searchBundle('nothing here', 'https://cdn/x/'), undefined)
	const chunk = `x("searchDesktop","query","${'1'.repeat(64)}",y),z("searchTracks","query","${'b'.repeat(64)}",w)`
	assert.equal(persistedHash(chunk, 'searchTracks'), 'b'.repeat(64))
	assert.equal(persistedHash(chunk, 'searchAlbums'), undefined)
})

test('credits: one entry per person, subroles or the group as the role', () => {
	// trimmed from track-credits-view for Blinding Lights (28/09/2026)
	const body = {
		roleCredits: [
			{ roleTitle: 'Performers', artists: [{ name: 'The Weeknd', subroles: ['main artist'] }] },
			{ roleTitle: 'Writers', artists: [{ name: 'Max Martin', subroles: [] }, { name: 'Abel Tesfaye', subroles: [] }] },
			{ roleTitle: 'Producers', artists: [{ name: 'Max Martin', subroles: ['producer'] }, { name: 'The Weeknd', subroles: ['producer'] }, { name: ' ', subroles: [] }] }
		],
		sourceNames: ['Republic Records']
	}
	assert.deepEqual(parseCredits(body), {
		people: [
			{ name: 'The Weeknd', roles: ['main artist', 'producer'] },
			{ name: 'Max Martin', roles: ['writer', 'producer'] },
			{ name: 'Abel Tesfaye', roles: ['writer'] }
		],
		sources: ['Republic Records']
	})
	assert.deepEqual(parseCredits(undefined), { people: [], sources: [] })
})

test('artist visuals: the widest source of each image, only from Spotify CDNs', () => {
	const img = (id: string, ...w: number[]) => w.map((width) => ({ url: `https://i.scdn.co/image/${id}${width}`, width, height: width }))
	const body = {
		data: {
			artistUnion: {
				headerImage: { data: { sources: [{ url: 'https://image-cdn-fa.spotifycdn.com/image/h1495', maxWidth: 1495 }, { url: 'https://image-cdn-fa.spotifycdn.com/image/h2660', maxWidth: 2660 }] } },
				visuals: { avatarImage: { sources: img('a', 160, 640, 320) }, gallery: { items: [{ sources: img('g', 640) }, { sources: [{ url: 'http://evil.example/x.jpg', width: 9999 }] }, { sources: [{ url: 'https://i.scdn.co/x");position:fixed;inset:0', width: 9999 }] }] } },
				profile: { biography: { text: 'Born in <a href="spotify:artist:x">Milan</a> &amp; raised there.' } }
			}
		}
	}
	assert.deepEqual(parseVisuals(body), {
		avatar: 'https://i.scdn.co/image/a640',
		header: 'https://image-cdn-fa.spotifycdn.com/image/h2660',
		gallery: ['https://i.scdn.co/image/g640'],
		bio: 'Born in Milan & raised there.'
	})
	assert.deepEqual(parseVisuals({ data: { artistUnion: { __typename: 'NotFound' } } }), { avatar: undefined, header: undefined, gallery: [], bio: undefined })
})

test('artist by name: only one artist with exactly that name', () => {
	assert.equal(nameKey('  Guè   Pequeno '), 'gue pequeno')
	const items = [{ name: 'Guè', id: 'A' }, { name: 'David Guetta', id: 'B' }]
	assert.equal(sameName(items, 'Gue'), 'A')
	assert.equal(sameName(items, 'Guè Pequeno'), null)
	assert.equal(sameName([...items, { name: 'GUÈ', id: 'C' }], 'Guè'), null)
})

test('track search: the cover of the first hit', () => {
	const hit = (w: number) => ({ item: { data: { albumOfTrack: { coverArt: { sources: [{ url: `https://i.scdn.co/image/c${w}`, width: w }, { url: 'https://i.scdn.co/image/c64', width: 64 }] } } } } })
	assert.equal(searchCover([hit(640), hit(300)]), 'https://i.scdn.co/image/c640')
	assert.equal(searchCover([]), undefined)
})

test('Spotify search: title, primary artist and length of each track, only strings', () => {
	const item = (name: unknown, artist: unknown, ms?: number) => ({ item: { data: { name, artists: { items: [{ profile: { name: artist } }, { profile: { name: 'Elodie' } }] }, duration: { totalMilliseconds: ms } } } })
	const body = { data: { searchV2: { tracksV2: { items: [item('Pensare Male (con Elodie)', 'The Kolors', 209000), item({ x: 1 }, 'X'), item('Y', null)] } } } }
	assert.deepEqual(parseSearch(body), { tracks: [{ title: 'Pensare Male (con Elodie)', artist: 'The Kolors', durationMs: 209000 }] })
	assert.equal(parseSearch({ errors: [] }), undefined)
	const lyric = { data: { searchV2: { tracksV2: { items: [{ ...item('Non guardarmi così', 'Sfera Ebbasta'), matchedFields: ['LYRICS'] }] } } } }
	assert.equal(parseSearch(lyric)!.tracks[0]!.lyrics, true)
})

test('an artist is proven by the recordings: one with that name among them, or nobody', () => {
	const one = { name: 'Nova', id: 'f' }
	const other = { name: 'Nova', id: 'b' }
	assert.equal(provenArtist([[one], [one, { name: 'Guest', id: 'g' }], []], 'nova'), 'f')
	// a catalogue page mixing namesakes, or recordings Spotify does not have
	assert.equal(provenArtist([[one], [other]], 'Nova'), null)
	assert.equal(provenArtist([[], []], 'Nova'), null)
})

test('artist visuals: the header colour and the artist pick', () => {
	const v = parseVisuals({ data: { artistUnion: {
		visualIdentity: { wideFullBleedImage: { extractedColorSet: { highContrast: { backgroundBase: { red: 135, green: 59, blue: 0 } } } } },
		profile: { pinnedItem: { type: 'ALBUM', title: 'Night Sky', subtitle: 'Single', comment: '', itemV2: { data: { coverArt: { sources: [{ url: 'https://i.scdn.co/image/c', width: 300 }] } } } } }
	} } })
	assert.equal(v.color, 'rgb(135 59 0)')
	assert.deepEqual(v.pick, { type: 'ALBUM', title: 'Night Sky', subtitle: 'Single', comment: undefined, cover: 'https://i.scdn.co/image/c', image: undefined })
})
