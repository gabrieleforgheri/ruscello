import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb, setSetting } from './db.ts'
import { chart, chartCards, chartCode, chartList } from './charts.ts'
import { mix, mixList, saveMix } from './mixes.ts'
import { parseEmbedPlaylist } from './spotify.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-charts-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

const IT = 'A'.repeat(22)
const GLOBAL = 'B'.repeat(22)
setSetting('topCharts', `it=${IT}, global = ${GLOBAL}, xx=troppo-corto, IT=${IT}`)
setSetting('topChartsFeatured', 'global')
setSetting('topChartsPauseMs', '0')

const song = (n: number, title: string, artist: string) => ({ uri: `spotify:track:${String(n).padStart(22, 's')}`, title, subtitle: artist })
const embed = (trackList: unknown[]) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { name: 'Top 50', trackList } } } } } })}</script></html>`
const HOUR = 3_600_000

/** Spotify's embed pages by playlist id, and a Deezer that knows the songs of `deezer` by title. */
function fakeNet(pages: Record<string, unknown[]>, deezer: Record<string, number>, down = false) {
	const real = globalThis.fetch
	const calls = { spotify: 0, deezer: 0 }
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url)
		if (u.hostname === 'open.spotify.com') {
			calls.spotify++
			const list = pages[u.pathname.split('/').pop()!]
			return list ? new Response(embed(list)) : new Response('', { status: 404 })
		}
		calls.deezer++
		if (down) throw new Error('Deezer non risponde')
		const hit = Object.entries(deezer).find(([title]) => u.searchParams.get('q')?.includes(title))
		return new Response(JSON.stringify({ data: hit ? [{ id: hit[1], title: hit[0], artist: { id: hit[1], name: `Artista ${hit[0]}` }, album: { id: hit[1], title: 'Album' }, duration: 200 }] : [] }))
	}) as typeof fetch
	return { calls, restore: () => (globalThis.fetch = real) }
}
const ids = (c: { songs: { id: string }[] } | undefined) => c?.songs.map((t) => t.id)

test('parseEmbedPlaylist: songs in order, nothing from a page that changed', () => {
	assert.deepEqual(parseEmbedPlaylist(embed([song(1, 'Uno', 'A, B'), { uri: 'spotify:episode:x', title: 'Podcast', subtitle: 'x' }, { title: 'senza uri' }])), [
		{ id: `${'s'.repeat(21)}1`, title: 'Uno', artist: 'A, B' }
	])
	for (const html of ['', '<html></html>', embed('non una lista' as never), '<script id="__NEXT_DATA__" type="application/json">{rotto</script>']) assert.deepEqual(parseEmbedPlaylist(html), [])
})

test('only the charts of the setting exist, each with one spelling', () => {
	assert.deepEqual([...chartList()], [['it', IT], ['global', GLOBAL]])
	assert.equal(chartCode('mx-top-it'), 'it')
	for (const id of ['mx-top-xx', 'mx-top-IT', 'mx-top-it ', 'mx-top-', 'mx-top-fr', 'top-it']) assert.equal(chartCode(id), undefined)
})

test('a chart: Spotify order, Deezer songs, searched once, renewed behind the answer', async () => {
	const t0 = Date.UTC(2026, 9, 12, 10)
	const net = fakeNet({ [IT]: [song(1, 'Uno', 'Artista Uno, Altro'), song(2, 'Due', 'Artista Due'), song(3, 'Introvabile', 'Nessuno')] }, { Uno: 9001, Due: 9002, Tre: 9003 })
	try {
		const first = (await chart('mx-top-it', t0))!
		assert.deepEqual(ids(first), ['tr-9001', 'tr-9002'])
		assert.deepEqual([first.id, first.kind, first.name, first.featured, first.coverArt, first.artists], ['mx-top-it', 'chart', 'it', false, 'al-9001', ['Artista Uno', 'Artista Due']])
		assert.equal(await chart('mx-top-xx', t0), undefined)
		// one page; one search each for the found ones, two tries for the missing one
		assert.deepEqual(net.calls, { spotify: 1, deezer: 4 })
		// still fresh: nobody is asked
		assert.deepEqual(ids(await chart('mx-top-it', t0 + HOUR)), ['tr-9001', 'tr-9002'])
		assert.deepEqual(net.calls, { spotify: 1, deezer: 4 })
	} finally {
		net.restore()
	}
	// the day after on Spotify: new order and a new song. The old list is answered at once
	const next = fakeNet({ [IT]: [song(2, 'Due', 'Artista Due'), song(4, 'Tre', 'Artista Tre'), song(1, 'Uno', 'Artista Uno'), song(3, 'Introvabile', 'Nessuno')] }, { Uno: 9001, Due: 9002, Tre: 9003 })
	try {
		assert.deepEqual(ids(await chart('mx-top-it', t0 + 7 * HOUR)), ['tr-9001', 'tr-9002'])
		await new Promise((r) => setTimeout(r, 50))
		assert.deepEqual(ids(await chart('mx-top-it', t0 + 7 * HOUR + 60_000)), ['tr-9002', 'tr-9003', 'tr-9001'])
		// only the new song was searched: the missing one waits for topChartsRetryHours
		assert.deepEqual(next.calls, { spotify: 1, deezer: 1 })
	} finally {
		next.restore()
	}
})

test('Deezer down: nothing remembered, tried again after an hour', async () => {
	const t0 = Date.UTC(2026, 9, 12, 10)
	const down = fakeNet({ [GLOBAL]: [song(5, 'Quattro', 'Artista Quattro')] }, {}, true)
	try {
		assert.equal(await chart('mx-top-global', t0), undefined)
		assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM spotify_tracks WHERE spotify_id LIKE ?').get('%5')!.n, 0)
		assert.equal(await chart('mx-top-global', t0 + 600_000), undefined)
		assert.equal(down.calls.spotify, 1)
		// a chart still being built is "not there yet" after topChartsWaitSeconds, it does not hang
		setSetting('topChartsWaitSeconds', '0')
		assert.equal(await chart('mx-top-global', t0 + 2 * HOUR), undefined)
		setSetting('topChartsWaitSeconds', '30')
		await new Promise((r) => setTimeout(r, 50))
	} finally {
		down.restore()
	}
	const up = fakeNet({ [GLOBAL]: [song(5, 'Quattro', 'Artista Quattro')] }, { Quattro: 9004 })
	try {
		assert.deepEqual(ids(await chart('mx-top-global', t0 + 3 * HOUR + 60_000)), ['tr-9004'])
	} finally {
		up.restore()
	}
})

test('/mix: every chart as a card in its own key, savable, old apps do not see the kind', async () => {
	const now = Date.UTC(2026, 9, 12, 12)
	const net = fakeNet({}, {})
	try {
		assert.deepEqual(chartCards(now).map((c) => [c.id, c.featured, c.coverArt]), [['mx-top-it', false, 'al-9002'], ['mx-top-global', true, 'al-9004']])
		const u = createUser('classifiche', 'segreta', false)
		assert.equal(await saveMix(u.id, 'mx-top-it', true, now), true)
		assert.equal(await saveMix(u.id, 'mx-top-fr', true, now), false)
		const list = await mixList(u.id, now)
		assert.deepEqual(list.charts.map((c) => c.id), ['mx-top-it', 'mx-top-global'])
		assert.deepEqual(list.savedMore.map((c) => c.id), ['mx-top-it'])
		assert.ok(![...list.forYou, ...list.saved, ...list.daily].some((c) => (c.kind as string) === 'chart'))
		assert.deepEqual(ids(await mix(u.id, 'mx-top-it', now)), ['tr-9002', 'tr-9003', 'tr-9001'])
		// the charts are fresh: the Home does not go to Spotify (Deezer is asked the genres by the mixes)
		assert.equal(net.calls.spotify, 0)
	} finally {
		net.restore()
	}
})
