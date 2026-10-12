import * as catalog from './catalog.ts'
import { getDb, getSetting, param } from './db.ts'
import * as library from './library.ts'
import { playlistSongs, type PlaylistSong } from './spotify.ts'

/* Spotify's Top 50 of each country and Global as read-only playlists of yG Music
 * (`mx-top-<code>`, owner 12/10/2026), like its Charts page.
 *
 * - Which charts: the `topCharts` setting, country code (or `global`) = Spotify playlist id.
 * - The songs come from the playlist's public embed page (spotify.ts `playlistSongs`): title and
 *   artists, no ISRC. Each is looked up on Deezer once (`catalog.findTrack`, strict: a missing
 *   song is better than a wrong one) and remembered in `spotify_tracks`: a chart changes a few
 *   songs a day, so a rebuild costs one page and a few searches.
 * - A chart is rebuilt when older than `topChartsRefreshHours`, in the background: the answer is
 *   the stored list (`charts` table), which also survives a restart or a day without Spotify.
 *   Only the very first opening of a chart waits for it, at most `topChartsWaitSeconds`.
 *   ponytail: a lookup has no time limit of its own (undici's 300 s): a Deezer exit that swallows
 *   requests slows the queue down, it does not stop it; an AbortSignal in findTrack if it happens.
 * - One chart at a time, one song at a time, with a pause after every search: Deezer's ~50
 *   requests / 5 s are for the people listening.
 * The same for everyone: snoozed songs stay in. */

const PREFIX = 'mx-top-'
const HOUR = 3_600_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type ChartCard = { id: string; kind: 'chart'; name: string; artists: string[]; coverArt: string; featured: boolean }

/** `topCharts`: country code or `global` → Spotify playlist id, in the setting's order. */
export function chartList(): Map<string, string> {
	const pairs = getSetting('topCharts').split(',').map((p) => p.trim().split(/\s*=\s*/))
	return new Map(pairs.filter((p) => p.length === 2 && /^([a-z]{2}|global)$/.test(p[0]!) && /^[A-Za-z0-9]{22}$/.test(p[1]!)) as [string, string][])
}

/** The code of a chart id, only when the chart is in the setting: one spelling per chart. */
export const chartCode = (id: string) => (id.startsWith(PREFIX) && chartList().has(id.slice(PREFIX.length)) ? id.slice(PREFIX.length) : undefined)

function stored(code: string): { at: number; ids: string[] } | undefined {
	const row = getDb().prepare('SELECT built_at, tracks FROM charts WHERE code = ?').get(code) as { built_at: number; tracks: string } | undefined
	return row && { at: row.built_at, ids: JSON.parse(row.tracks) }
}

/** The Deezer song of a Spotify one, or undefined when Deezer does not have it (asked again
 *  after `topChartsRetryHours`). Throws when Deezer does not answer: nothing is remembered. */
async function deezerId(song: PlaylistSong, now: number): Promise<string | undefined> {
	const known = getDb().prepare('SELECT deezer_id, checked_at FROM spotify_tracks WHERE spotify_id = ?').get(song.id) as { deezer_id: string | null; checked_at: number } | undefined
	if (known && (known.deezer_id || now - known.checked_at < param('topChartsRetryHours') * HOUR)) return known.deezer_id ?? undefined
	const found = await catalog.findTrack({ title: song.title, artist: song.artist }).finally(() => sleep(param('topChartsPauseMs')))
	getDb().prepare('INSERT OR REPLACE INTO spotify_tracks (spotify_id, deezer_id, checked_at) VALUES (?, ?, ?)').run(song.id, found?.id ?? null, now)
	return found?.id
}

async function build(code: string, now: number): Promise<void> {
	const playlist = chartList().get(code)
	const songs = playlist ? await playlistSongs(playlist) : []
	if (!songs.length) throw new Error('no songs from Spotify')
	const ids: string[] = []
	let failed = 0
	for (const song of songs) {
		const id = await deezerId(song, now).catch(() => void failed++)
		if (id && !ids.includes(id)) ids.push(id)
	}
	// Deezer failed on some songs: a list already there is not replaced by a shorter one
	if (ids.length && (!failed || !stored(code))) getDb().prepare('INSERT OR REPLACE INTO charts (code, built_at, tracks) VALUES (?, ?, ?)').run(code, failed ? 0 : now, JSON.stringify(ids))
	if (failed || !ids.length) throw new Error(`${failed} of ${songs.length} songs not looked up on Deezer`)
}

let turn: Promise<unknown> = Promise.resolve()
const building = new Map<string, Promise<void>>()
const failedAt = new Map<string, number>()

/** Rebuilds a chart older than `topChartsRefreshHours`, after the ones already waiting. Never
 *  rejects: a failure is logged and tried again after an hour. */
function refresh(code: string, now: number): Promise<void> {
	const running = building.get(code)
	if (running) return running
	const have = stored(code)
	if ((have && now - have.at < param('topChartsRefreshHours') * HOUR) || now - (failedAt.get(code) ?? -HOUR) < HOUR) return Promise.resolve()
	const queued = Date.now()
	const job = turn
		.then(() => build(code, now))
		.catch((e) => {
			// the hour runs from the failure, not from the queueing: behind a slow Deezer a chart can wait longer than that
			failedAt.set(code, now + Date.now() - queued)
			console.warn('chart:', code, (e as Error)?.message ?? e)
		})
		.finally(() => building.delete(code))
	building.set(code, job)
	turn = job
	return job
}

const featured = () => new Set(getSetting('topChartsFeatured').split(',').map((c) => c.trim()))

function card(code: string, shown: Set<string>): ChartCard {
	const top = library.load<catalog.CTrack>((stored(code)?.ids ?? []).slice(0, 3))
	return { id: PREFIX + code, kind: 'chart', name: code, artists: [...new Set(top.map((t) => t.artist))], coverArt: top[0]?.albumId ?? '', featured: shown.has(code) }
}

/** Every chart as a card, in the setting's order (`name` is the country code: the app writes the
 *  title in its language). Old ones are renewed in the background, the featured first. */
export function chartCards(now = Date.now()): ChartCard[] {
	const shown = featured()
	const codes = [...chartList().keys()]
	for (const code of [...codes.filter((c) => shown.has(c)), ...codes.filter((c) => !shown.has(c))]) void refresh(code, now)
	return codes.map((code) => card(code, shown))
}

/** A chart with its songs, or undefined when it is not in the setting or has no songs yet. */
export async function chart(id: string, now = Date.now()) {
	const code = chartCode(id)
	if (!code) return undefined
	const job = refresh(code, now)
	// the first opening ever waits for the build (~50 searches), but not for a whole queue of charts: then it is "not there yet"
	if (!stored(code)) await Promise.race([job, sleep(param('topChartsWaitSeconds') * 1000)])
	const songs = library.load<catalog.CTrack>(stored(code)?.ids ?? [])
	return songs.length ? { ...card(code, featured()), songs } : undefined
}
