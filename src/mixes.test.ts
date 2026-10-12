import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb, setSetting } from './db.ts'
import { rememberAll, type CTrack } from './catalog.ts'
import { hide, star, unstar } from './library.ts'
import { autoplay, blend, clusters, contextKey, knownTracks, mix, mixList, recommended, uniq, smartMore, smartPicks, vote } from './mixes.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-mix-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)
const user = createUser('mix', 'segreta', false)
// no Spotify charts here: mixList would read them from the network (charts.test.ts)
setSetting('topCharts', '')

const track = (n: number, artist = n % 3, genre?: string): CTrack => ({
	id: `tr-${n}`, kind: 'track', deezerId: String(n), title: `Brano ${n}`,
	artist: `Artista ${artist}`, artistId: `ar-${artist}`, album: `Album ${n}`, albumId: `al-${n}`, duration: 200, popularity: n, genre
})
const gw = (t: CTrack) => ({ SNG_ID: t.deezerId, SNG_TITLE: t.title, ART_ID: t.artistId.slice(3), ART_NAME: t.artist, ALB_ID: t.albumId.slice(3), ALB_TITLE: t.album, DURATION: '200', RANK: String(t.popularity) })

/** Deezer finto: ogni brano n consiglia se stesso, 100+n e i brani da 101 a 108. */
function fakeDeezer() {
	const real = globalThis.fetch
	globalThis.fetch = (async (url: string, init?: RequestInit) => {
		const u = new URL(url)
		const json = (body: unknown, headers = {}) => new Response(JSON.stringify(body), { headers })
		if (u.searchParams.get('method') === 'deezer.getUserData') return json({ error: [], results: { checkForm: 'tok' } }, { 'set-cookie': 'sid=1; Path=/' })
		if (u.searchParams.get('method') === 'song.getSearchTrackMix') {
			const n = Number(JSON.parse(String(init?.body)).sng_id)
			return json({ error: [], results: { data: [n, 100 + n, 101, 102, 103, 104, 105, 106, 107, 108].map((m) => gw(track(m, 9))) } })
		}
		if (u.pathname === '/genre') return json({ data: [{ id: '116', name: 'Rap' }] })
		if (u.pathname === '/chart/116/tracks') return json({ data: [500, 501, 502, 503, 504, 505, 506, 507].map((n) => ({ id: n, title: `Rap ${n}`, artist: { id: 8, name: 'Artista 8' }, album: { id: n, title: 'X' }, duration: 200 })) })
		return json({ data: [] })
	}) as typeof fetch
	return () => (globalThis.fetch = real)
}

test('vote: prima i consigliati da piu\' semi, mai quelli gia\' nella playlist', () => {
	const [a, b, c] = [track(1), track(2), track(3)]
	const altroId = { ...a, id: 'tr-99', deezerId: '99' }
	assert.deepEqual(vote([[b, c], [c, altroId], [c, b]], [a]).map((t) => t.id), ['tr-3', 'tr-2'])
})

test('blend: la lista corta distribuita in quella lunga', () => {
	assert.deepEqual(blend<number | string>([1, 2, 3], ['a', 'b', 'c', 'd', 'e', 'f']), [1, 'a', 'b', 2, 'c', 'd', 3, 'e', 'f'])
	assert.deepEqual(blend<number | string>([1, 2, 3, 4, 5, 6, 7], ['a', 'b', 'c']), [1, 'a', 2, 3, 'b', 4, 5, 'c', 6, 7])
	assert.deepEqual(blend<number | string>([1, 2], []), [1, 2])
})

test('clusters: artisti collegati dai simili, anche in una direzione sola', () => {
	const related = new Map([['a', ['b']], ['c', ['b', 'x']], ['d', []]])
	assert.deepEqual(clusters(['a', 'b', 'c', 'd'], related).map((g) => g.toSorted()), [['a', 'b', 'c'], ['d']])
})

test('Smart Shuffle: uno ogni tre, stesso giorno stessi consigli, niente nascosti', async () => {
	const restore = fakeDeezer()
	try {
		const songs = Array.from({ length: 15 }, (_, i) => track(i + 1))
		rememberAll(songs)
		for (const t of songs) star(user.id, t.id)
		const now = Date.UTC(2026, 8, 26, 10)
		const picks = await smartPicks(user, 'liked', now)
		assert.equal(picks.length, 5)
		// 101-108 li consigliano tutti i semi: vengono prima, i piu' popolari in testa
		assert.deepEqual(picks.map((t) => t.id), ['tr-108', 'tr-107', 'tr-106', 'tr-105', 'tr-104'])
		assert.ok(picks.every((t) => !songs.some((s) => s.id === t.id)))
		assert.deepEqual((await smartPicks(user, 'liked', now + 3_600_000)).map((t) => t.id), picks.map((t) => t.id))
		hide(user.id, 'liked', 'tr-108')
		assert.ok(!(await smartPicks(user, 'liked', now)).some((t) => t.id === 'tr-108'))
		// il nascosto vale solo in quella playlist
		getDb().prepare("INSERT INTO playlists (id, user_id, name, public, created_at, changed_at) VALUES (7, ?, 'p', 0, 0, 0)").run(user.id)
		songs.forEach((t, i) => getDb().prepare('INSERT INTO playlist_tracks VALUES (7, ?, ?)').run(i, t.id))
		assert.ok((await smartPicks(user, '7', now)).some((t) => t.id === 'tr-108'))
		// col "+" il brano entra nella playlist: non e' piu' un consiglio, e ne arrivano altri simili
		getDb().prepare('INSERT INTO playlist_tracks VALUES (7, 99, ?)').run('tr-107')
		assert.ok(!(await smartPicks(user, '7', now)).some((t) => t.id === 'tr-107'))
		const more = await smartMore(user, '7', 'tr-107', 3, now)
		assert.equal(more.length, 3)
		const shown = new Set([...(await smartPicks(user, '7', now)).map((t) => t.id), ...songs.map((t) => t.id), 'tr-107'])
		assert.ok(more.every((t) => !shown.has(t.id)))
	} finally {
		restore()
	}
})

test('Smart Shuffle: sotto i 15 brani niente consigli', async () => {
	const other = createUser('pochi', 'segreta', false)
	star(other.id, 'tr-1')
	assert.deepEqual(await smartPicks(other, 'liked'), [])
})

test('mix: le file compaiono solo con abbastanza brani noti, un terzo noti e il resto nuovi', async () => {
	const restore = fakeDeezer()
	try {
		const u = createUser('ascolta', 'segreta', false)
		const now = Date.UTC(2026, 8, 27, 10)
		// artista 5: 20 brani rap ascoltati; artista 6: 2 brani soli
		const songs = [...Array.from({ length: 20 }, (_, i) => track(200 + i, 5, 'Rap')), track(300, 6), track(301, 6)]
		rememberAll(songs)
		for (const t of songs) {
			getDb().prepare("INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, 'stream')").run(u.id, t.id, now - 3_600_000)
			getDb().prepare('INSERT INTO plays (user_id, entity_id, play_count, last_played) VALUES (?, ?, 1, ?)').run(u.id, t.id, now - 3_600_000)
		}
		const list = await mixList(u.id, now)
		assert.deepEqual(list.artist.map((m) => m.id), ['mx-ar-5'])
		assert.deepEqual(list.genre.map((m) => [m.id, m.name]), [['mx-g-116', 'Rap']])
		assert.deepEqual(list.daily.map((m) => m.id), ['mx-daily-1'])
		const heard = (m: { songs: CTrack[] }) => m.songs.filter((t) => songs.some((s) => s.id === t.id)).length
		// Deezer consiglia pochi brani nuovi: il mix si completa con tutti i noti
		const m = (await mix(u.id, 'mx-ar-5', now))!
		assert.equal(heard(m), 20)
		assert.ok(m.songs.length - 20 >= 16, `${m.songs.length - 20} nuovi`)
		assert.equal(await mix(u.id, 'mx-ar-6', now), undefined)
		// il mix del genere prende le novita' dalla classifica del genere
		const g = (await mix(u.id, 'mx-g-116', now))!
		assert.equal(g.songs.filter((t) => t.artist === 'Artista 8').length, 8)
		// con abbastanza brani nuovi: un terzo noti, e un brano gia' ascoltato una volta non e' nuovo
		setSetting('mixSize', '12')
		getDb().prepare('INSERT INTO plays (user_id, entity_id, play_count, last_played) VALUES (?, ?, 1, 0)').run(u.id, 'tr-108')
		try {
			const next = (await mix(u.id, 'mx-ar-5', now + 86_400_000))!
			assert.equal(next.songs.length, 12)
			assert.equal(heard(next), 4)
			assert.ok(!next.songs.some((t) => t.id === 'tr-108'))
			assert.ok(songs.some((s) => s.id === next.songs[0]!.id) && !songs.some((s) => s.id === next.songs[1]!.id))
		} finally {
			setSetting('mixSize', '50')
		}
	} finally {
		restore()
	}
})

test('Recommended: from one song, 10 at a time, Refresh moves on and wraps, added songs drop out', async () => {
	const restore = fakeDeezer()
	try {
		const owner = createUser('consigli', 'segreta', false)
		const seed = track(3)
		rememberAll([seed])
		getDb().prepare("INSERT INTO playlists (id, user_id, name, public, created_at, changed_at) VALUES (8, ?, 'una', 0, 0, 0)").run(owner.id)
		getDb().prepare('INSERT INTO playlist_tracks VALUES (8, 0, ?)').run(seed.id)
		const now = Date.UTC(2026, 9, 7, 10)
		// one seed: its Track Mix minus itself = 101..108 (8 songs), fewer than 10: all of them
		const first = await recommended(owner, '8', 0, now)
		assert.equal(first.length, 8)
		assert.ok(!first.some((t) => t.id === seed.id))
		// 3 at a time: Refresh shows the next 3, and after the last ones starts again
		setSetting('recommendedCount', '3')
		const pages = [0, 1, 2].map((p) => recommended(owner, '8', p, now))
		const [a, b, c] = (await Promise.all(pages)).map((l) => l.map((t) => t.id))
		assert.deepEqual(a, first.slice(0, 3).map((t) => t.id))
		assert.deepEqual(b, first.slice(3, 6).map((t) => t.id))
		assert.deepEqual(c, [...first.slice(6), first[0]!].map((t) => t.id))
		setSetting('recommendedCount', '10')
		// a song added from the block is no longer recommended
		getDb().prepare('INSERT INTO playlist_tracks VALUES (8, 1, ?)').run(first[0]!.id)
		const after = await recommended(owner, '8', 0, now)
		assert.equal(after.length, 7)
		assert.ok(!after.some((t) => t.id === first[0]!.id))
		// an empty playlist has nothing to go on
		getDb().prepare("INSERT INTO playlists (id, user_id, name, public, created_at, changed_at) VALUES (9, ?, 'vuota', 0, 0, 0)").run(owner.id)
		assert.deepEqual(await recommended(owner, '9', 0, now), [])
	} finally {
		restore()
	}
})

test('only one spelling of a source reaches the daily cache', () => {
	for (const ok of ['liked', '7', '120', 'dp-908622995']) assert.equal(contextKey(ok), ok)
	for (const bad of ['07', '0x7', '7.0', ' 7', '0', 'dp-07', 'dp-x', 'mx-daily-1', '', 'liked2']) assert.equal(contextKey(bad), undefined)
})

test('Radio: the song first, then its Track Mix in order, each once; saved radios are listed', async () => {
	const restore = fakeDeezer()
	try {
		const owner = createUser('radio', 'segreta', false)
		const seed = track(4)
		rememberAll([seed])
		const r = await mix(owner.id, 'mx-radio-tr-4', Date.UTC(2026, 9, 7, 10))
		assert.equal(r?.kind, 'radio')
		assert.equal(r?.name, 'Brano 4')
		assert.equal(r?.songs[0]?.id, 'tr-4')
		// Track Mix of 4 = 4, 104, 101..108: 104 once, 4 not again
		assert.deepEqual(r?.songs.slice(1, 4).map((t) => t.id), ['tr-104', 'tr-101', 'tr-102'])
		assert.equal(new Set(r?.songs.map((t) => t.id)).size, r?.songs.length)
		assert.equal(await mix(owner.id, 'mx-radio-xx-4'), undefined)
		const { saveMix } = await import('./mixes.ts')
		assert.equal(await saveMix(owner.id, 'mx-radio-tr-4', true), true)
		assert.equal(await saveMix(owner.id, 'mx-radio-tr-04', true), false)
		assert.equal(await saveMix(owner.id, 'x'.repeat(5000), true), false)
		assert.equal(await mix(owner.id, 'mx-radio-tr-04'), undefined)
		assert.deepEqual((await mixList(owner.id)).saved.map((m) => m.id), ['mx-radio-tr-4'])
	} finally {
		restore()
	}
})

test('uniq keeps the order and drops repeats and excluded songs', () => {
	assert.deepEqual(uniq([track(1), track(2), track(1), track(3)], [track(3)]).map((t) => t.id), ['tr-1', 'tr-2'])
})

test('Autoplay: songs like the last ones, never the queue nor the seeds', async () => {
	const restore = fakeDeezer()
	try {
		rememberAll([track(5), track(6)])
		const got = (await autoplay(1, ['tr-5', 'tr-6'], ['tr-101', 'tr-102'])).map((t) => t.id)
		assert.ok(got.length > 0)
		assert.ok(!got.some((id) => ['tr-5', 'tr-6', 'tr-101', 'tr-102'].includes(id)))
		// recommended by both seeds first
		assert.equal(got[0], 'tr-108')
		assert.deepEqual(await autoplay(1, ['tr-999999'], []), [])
	} finally {
		restore()
	}
})

test('Snooze keeps a song out of recommendations, only for its days; taste exclusion drops plays', async () => {
	const restore = fakeDeezer()
	try {
		const { hide, snoozed, tasteExcluded, TASTE, TASTE_PLAYLIST, SNOOZE } = await import('./library.ts')
		const u = createUser('rimanda', 'segreta', false)
		rememberAll([track(7)])
		getDb().prepare("INSERT INTO playlists (id, user_id, name, public, created_at, changed_at) VALUES (11, ?, 'r', 0, 0, 0)").run(u.id)
		getDb().prepare('INSERT INTO playlist_tracks VALUES (11, 0, ?)').run('tr-7')
		const now = Date.UTC(2026, 9, 7, 12)
		const before = (await recommended(u, '11', 0, now)).map((t) => t.id)
		assert.ok(before.includes('tr-101'))
		hide(u.id, SNOOZE, 'tr-101')
		assert.ok(!(await recommended(u, '11', 0, Date.now())).some((t) => t.id === 'tr-101'))
		// the snooze is over after snoozeDays
		assert.ok(!snoozed(u.id, Date.now() + 31 * 86_400_000).has('tr-101'))
		// taste: a song, and every song of an excluded playlist
		getDb().prepare('INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, ?)').run(u.id, 'tr-7', Date.now(), 'stream')
		getDb().prepare('INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, ?)').run(u.id, 'tr-8', Date.now(), 'stream')
		assert.ok(knownTracks(u.id).has('tr-7'))
		hide(u.id, TASTE_PLAYLIST, '11')
		hide(u.id, TASTE, 'tr-8')
		assert.deepEqual([...tasteExcluded(u.id)].sort(), ['tr-7', 'tr-8'])
		assert.ok(!knownTracks(u.id).has('tr-7') && !knownTracks(u.id).has('tr-8'))
	} finally {
		restore()
	}
})

test('a new snooze after the old one ran out starts again; the hidden rows have a cap', async () => {
	const { hide, snoozed, SNOOZE } = await import('./library.ts')
	const u = createUser('cap', 'segreta', false)
	const old = Date.now() - 40 * 86_400_000
	hide(u.id, SNOOZE, 'tr-5', old)
	assert.ok(!snoozed(u.id).has('tr-5'))
	hide(u.id, SNOOZE, 'tr-5')
	assert.ok(snoozed(u.id).has('tr-5'))
	setSetting('hiddenMax', '100')
	for (let i = 1; i < 100; i++) hide(u.id, 'gusto', `tr-${1000 + i}`)
	assert.equal(hide(u.id, 'gusto', 'tr-9999'), false)
	setSetting('hiddenMax', '5000')
})

test("What's New: followed artists' releases of the last days, newest first", async () => {
	const real = globalThis.fetch
	const day = (d: number) => new Date(Date.UTC(2026, 9, 7) - d * 86_400_000).toISOString().slice(0, 10)
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url)
		const json = (b: unknown) => new Response(JSON.stringify(b))
		if (u.pathname === '/artist/501') return json({ id: 501, name: 'Seguito' })
		if (u.pathname === '/artist/502') return json({ id: 502, name: 'Appena seguito' })
		if (u.pathname === '/artist/502/albums') return json({ data: [{ id: 9005, title: 'Oggi', release_date: day(0) }] })
		if (u.pathname === '/artist/501/albums')
			return json({ data: [{ id: 9001, title: 'Nuovo', release_date: day(2), record_type: 'single' }, { id: 9002, title: 'Vecchio', release_date: day(90) }, { id: 9003, title: 'Futuro', release_date: day(-10) }, { id: 9004, title: 'Ieri', release_date: day(1) }] })
		return json({ data: [] })
	}) as typeof fetch
	try {
		const { whatsNew } = await import('./mixes.ts')
		const u = createUser('novita', 'segreta', false)
		star(u.id, 'ar-501')
		const got = await whatsNew(u.id, Date.UTC(2026, 9, 7, 12))
		assert.deepEqual(got.map((a) => a.name), ['Ieri', 'Nuovo'])
		// like Spotify, a follow shows up right away, not tomorrow
		star(u.id, 'ar-502')
		assert.deepEqual((await whatsNew(u.id, Date.UTC(2026, 9, 7, 13))).map((a) => a.name), ['Oggi', 'Ieri', 'Nuovo'])
		unstar(u.id, 'ar-502')
		assert.deepEqual((await whatsNew(u.id, Date.UTC(2026, 9, 7, 14))).map((a) => a.name), ['Ieri', 'Nuovo'])
		setSetting('whatsNewMax', '1')
		assert.deepEqual((await whatsNew(u.id, Date.UTC(2026, 9, 8, 12))).map((a) => a.name), ['Ieri'])
		setSetting('whatsNewMax', '100')
	} finally {
		globalThis.fetch = real
	}
})

test('weekOf: the last Monday/Friday on the Rome day', async () => {
	const { weekOf } = await import('./mixes.ts')
	assert.equal(weekOf(Date.UTC(2026, 9, 8, 12), 1), '2026-10-05')
	assert.equal(weekOf(Date.UTC(2026, 9, 8, 12), 5), '2026-10-02')
	assert.equal(weekOf(Date.UTC(2026, 9, 9, 12), 5), '2026-10-09')
	// Sunday 23:30 UTC is already Monday in Rome
	assert.equal(weekOf(Date.UTC(2026, 9, 11, 23, 30), 1), '2026-10-12')
})

test('Discover Weekly: never heard nor liked, the same all week, new on Monday', async () => {
	const restore = fakeDeezer()
	try {
		const { recordPlay } = await import('./library.ts')
		const u = createUser('scoperta', 'segreta', false)
		rememberAll([track(1)])
		star(u.id, 'tr-1')
		recordPlay(u.id, 'tr-102')
		const thu = Date.UTC(2026, 9, 8, 12)
		const first = (await mix(u.id, 'mx-dw', thu))!.songs.map((t) => t.id)
		assert.ok(first.length > 0)
		assert.ok(!first.includes('tr-1') && !first.includes('tr-102'))
		// heard during the week: still there until Monday
		recordPlay(u.id, first[0]!)
		assert.deepEqual((await mix(u.id, 'mx-dw', thu + 86_400_000))!.songs.map((t) => t.id), first)
		assert.ok(!(await mix(u.id, 'mx-dw', Date.UTC(2026, 9, 12, 12)))!.songs.some((t) => t.id === first[0]))
		assert.ok((await mixList(u.id, thu)).forYou.some((c) => c.id === 'mx-dw' && c.kind === 'discover'))
	} finally {
		restore()
	}
})

test('periodOf: periods of five Rome days', async () => {
	const { periodOf } = await import('./mixes.ts')
	const start = periodOf(Date.UTC(2026, 9, 12, 12), 5)
	assert.equal(periodOf(Date.parse(start) + 4 * 86_400_000 + 3_600_000, 5), start)
	assert.notEqual(periodOf(Date.parse(start) + 5 * 86_400_000 + 3_600_000, 5), start)
	// 23:00 UTC of the day before is already that day in Rome
	assert.equal(periodOf(Date.parse(start) - 3_600_000, 5), start)
	assert.equal(periodOf(Date.parse(start) - 3 * 3_600_000, 5), new Date(Date.parse(start) - 5 * 86_400_000).toISOString().slice(0, 10))
})

test('On Repeat and Repeat Rewind: dated listens only, never both, fixed for the period, own keys in /mix', async () => {
	const { periodOf, saveMix } = await import('./mixes.ts')
	const u = createUser('ripete', 'segreta', false)
	// noon of the first day of a period
	const now = Date.parse(periodOf(Date.UTC(2026, 9, 12, 12), 5)) + 12 * 3_600_000
	const listen = (n: number, daysAgo: number, source = 'stream') =>
		getDb().prepare('INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, ?)').run(u.id, `tr-${n}`, now - daysAgo * 86_400_000, source)
	rememberAll(Array.from({ length: 40 }, (_, i) => track(700 + i)))
	// 700-711 twice this month; 712 once; 713 only as a rebuilt total
	for (let n = 700; n < 712; n++) [1, 2].forEach((d) => listen(n, d))
	listen(712, 1)
	for (let i = 0; i < 5; i++) listen(713, 3, 'plays')
	// 720-730 two months ago (Maloja); 730 came back this week, 731 is known only from a rebuilt total
	for (let n = 720; n <= 730; n++) listen(n, 60, 'maloja')
	listen(730, 2)
	listen(731, 60, 'plays')

	const ids = async (id: string, at = now) => ((await mix(u.id, id, at))?.songs ?? []).map((t) => t.id).toSorted()
	const month = Array.from({ length: 12 }, (_, i) => `tr-${700 + i}`)
	assert.deepEqual(await ids('mx-or'), month)
	assert.deepEqual(await ids('mx-rw'), Array.from({ length: 10 }, (_, i) => `tr-${720 + i}`))
	// not a ranking: a mixed order
	assert.notDeepEqual((await mix(u.id, 'mx-or', now))!.songs.map((t) => t.id), month)

	// yG Music 2.0.2 reads forYou and saved: the new kinds stay out of them
	assert.equal(await saveMix(u.id, 'mx-or', true, now), true)
	const list = await mixList(u.id, now)
	assert.deepEqual(list.repeat.map((c) => [c.id, c.kind]), [['mx-or', 'repeat'], ['mx-rw', 'rewind']])
	assert.ok(![...list.forYou, ...list.saved].some((c) => c.kind === 'repeat' || c.kind === 'rewind'))
	assert.deepEqual(list.savedMore.map((c) => c.id), ['mx-or'])

	// heard meanwhile: the same until the period ends, then the song comes in
	;[0, 0].forEach(() => listen(712, -1))
	assert.deepEqual(await ids('mx-or', now + 2 * 86_400_000), month)
	assert.ok((await ids('mx-or', now + 5 * 86_400_000)).includes('tr-712'))
	// snoozed songs drop at every answer
	hide(u.id, 'rimanda', 'tr-700', now)
	assert.ok(!(await ids('mx-or', now + 2 * 86_400_000)).includes('tr-700'))

	// too few songs: no list
	const few = createUser('ripetepoco', 'segreta', false)
	for (let n = 700; n < 705; n++) [1, 2].forEach((d) => getDb().prepare("INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, 'stream')").run(few.id, `tr-${n}`, now - d * 86_400_000))
	assert.equal(await mix(few.id, 'mx-or', now), undefined)
	assert.deepEqual((await mixList(few.id, now)).repeat, [])
})

test('Release Radar: the best song of each recent release of followed artists, newest first', async () => {
	const real = globalThis.fetch
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url)
		const json = (b: unknown) => new Response(JSON.stringify(b))
		const artist = { id: 601, name: 'Radar' }
		if (u.pathname === '/artist/601') return json(artist)
		if (u.pathname === '/artist/601/albums')
			return json({ data: [{ id: 9101, title: 'Venerdi', release_date: '2026-10-02' }, { id: 9102, title: 'Prima', release_date: '2026-09-25' }, { id: 9103, title: 'Vecchio', release_date: '2026-08-01' }, { id: 9104, title: 'Dopo', release_date: '2026-10-07' }] })
		const album = /^\/album\/(\d+)$/.exec(u.pathname)
		if (album) {
			const id = Number(album[1])
			return json({ id, title: `A${id}`, artist, tracks: { data: [1, 2].map((k) => ({ id: id * 10 + k, title: `T${id * 10 + k}`, duration: 200, rank: k === 2 ? 900 : 100, artist })) } })
		}
		return json({ data: [] })
	}) as typeof fetch
	try {
		const u = createUser('radar', 'segreta', false)
		star(u.id, 'ar-601')
		// Thursday: the radar is still last Friday's
		const got = (await mix(u.id, 'mx-rr', Date.UTC(2026, 9, 8, 12)))!.songs.map((t) => t.id)
		assert.deepEqual(got, ['tr-91012', 'tr-91022'])
	} finally {
		globalThis.fetch = real
	}
})
