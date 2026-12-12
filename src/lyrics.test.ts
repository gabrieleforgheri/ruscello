import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb } from './db.ts'
import { setSetting } from './db.ts'
import { agrees, fromLrcmux, lyricsFor, parseLrc, wordLine } from './lyrics.ts'
import { cueLines } from './subsonic/index.ts'

test('un .lrc diventa righe con i tempi, le intestazioni si buttano', () => {
	const lines = parseLrc(['[ar:Queen]', '[length:05:54]', '[00:07.13]Caught in a landslide', '[01:02.5]No escape', ''].join('\n'))
	assert.deepEqual(lines, [
		{ text: 'Caught in a landslide', startTimeMs: 7130 },
		{ text: 'No escape', startTimeMs: 62500 }
	])
})

test('un verso ripetuto porta piu tempi, e restano in ordine', () => {
	const lines = parseLrc('[01:10.00][00:20.00]Ritornello\n[00:05.00]Prima strofa')
	assert.deepEqual(
		lines.map((l) => l.startTimeMs),
		[5000, 20000, 70000]
	)
	assert.equal(lines[1]!.text, 'Ritornello')
})

test('a failed lookup is not remembered as "no lyrics"', async () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-lyrics-')))
	const track = { deezerId: '424242', title: 'Canzone', artist: 'Artista', duration: 200 }
	const real = globalThis.fetch
	let calls = 0
	let answer: () => Promise<Response> = async () => {
		throw new Error('timeout')
	}
	globalThis.fetch = (async () => {
		calls++
		return answer()
	}) as typeof fetch
	try {
		// no Deezer account in the tests, and LRCLIB does not answer: nothing found
		assert.deepEqual(await lyricsFor(track), { lines: [], synced: false })
		// LRCLIB is back: the track must not have been remembered as empty
		answer = async () => Response.json({ syncedLyrics: '[00:05.00]Prima strofa' })
		assert.deepEqual(await lyricsFor(track), { lines: [{ text: 'Prima strofa', startTimeMs: 5000 }], synced: true })
		// a found text is remembered: no more questions
		const before = calls
		assert.equal((await lyricsFor(track)).synced, true)
		assert.equal(calls, before)
	} finally {
		globalThis.fetch = real
	}
})

test('words become a line joined by single spaces', () => {
	const line = wordLine([
		{ text: 'Ti ', startMs: 100, endMs: 300 },
		{ text: ' ', startMs: 300, endMs: 310 },
		{ text: 'più', startMs: 310, endMs: 900 }
	])!
	assert.equal(line.text, 'Ti più')
	assert.equal(line.startTimeMs, 100)
	assert.equal(line.endTimeMs, 900)
	assert.equal(line.words!.length, 2)
})

test('cueLine byte ranges are inclusive UTF-8 offsets into the line', () => {
	const line = wordLine([
		{ text: 'più', startMs: 0, endMs: 10 },
		{ text: 'più', startMs: 10, endMs: 20 },
		{ text: 'su', startMs: 20, endMs: 30 }
	])!
	const [cl] = cueLines([{ text: 'intro' }, line])
	assert.equal(cl!.index, 1)
	const bytes = Buffer.from(cl!.value)
	for (const c of cl!.cue) assert.equal(bytes.subarray(c.byteStart, c.byteEnd + 1).toString(), c.value)
	assert.deepEqual(cl!.cue.map((c) => c.byteStart), [0, 5, 10])
})

test('lrcmux timings from another recording are refused', async () => {
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-lrcmux-')))
	const track = { deezerId: '1', title: 'Canzone', artist: 'Artista', duration: 200, isrc: 'ITAAA0000001' }
	const real = globalThis.fetch
	let asked = ''
	let hit: unknown
	globalThis.fetch = (async (url: string) => {
		asked = url
		return Response.json(hit)
	}) as typeof fetch
	const lines = (end: number) => [{ text: 'Ciao mondo', start: 1000, end, words: [{ text: 'Ciao ', start: 1000, end: 1500 }, { text: 'mondo', start: 1500, end }] }]
	try {
		hit = { track: { duration: 200 }, meta: { level: 'word' }, lines: [{ text: { x: 1 }, start: 0, end: 1 }, { text: 'a', start: 0, end: 1, words: [{ text: 'b', start: { y: 1 }, end: 2 }] }, ...lines(2000)] }
		assert.deepEqual((await fromLrcmux(track))?.lines.map((l) => l.text), ['Ciao mondo'], 'only strings and numbers pass')
		hit = { track: { duration: 201 }, meta: { level: 'word' }, lines: lines(2000) }
		const ok = await fromLrcmux(track)
		assert.ok(asked.includes('isrc=ITAAA0000001'))
		assert.deepEqual(ok?.lines[0]?.words?.map((w) => w.text), ['Ciao', 'mondo'])
		hit = { track: { duration: 230 }, meta: { level: 'word' }, lines: lines(2000) }
		assert.equal(await fromLrcmux(track), undefined, 'a recording 30 s longer')
		hit = { track: { duration: 200 }, meta: { level: 'word' }, lines: lines(260_000) }
		assert.equal(await fromLrcmux(track), undefined, 'words past the end of our track')
		hit = { track: { duration: 200 }, meta: { level: 'line' }, lines: lines(2000) }
		assert.equal(await fromLrcmux(track), undefined, 'line-level only')
		setSetting('lrcmux', 'no')
		hit = { track: { duration: 200 }, meta: { level: 'word' }, lines: lines(2000) }
		assert.equal(await fromLrcmux(track), undefined, 'turned off in the settings')
	} finally {
		globalThis.fetch = real
	}
})

test('word timings are checked against the synced lines (Deezer gave "Yellow" 55 s late)', () => {
	const cues = [
		{ text: 'Look at the stars', ms: 33640 },
		{ text: 'Look how they shine for you', ms: 36420 },
		{ text: '', ms: 40000 },
		{ text: 'And everything you do', ms: 41950 },
		{ text: 'Yeah, they were all "yellow"', ms: 47640 }
	]
	const at = (shift: number) => cues.filter((c) => c.text).map((c) => ({ text: c.text.replace(/[,"]/g, ''), startTimeMs: c.ms + shift }))
	assert.equal(agrees(at(300), cues), true, 'a few hundred ms apart is the same recording')
	assert.equal(agrees(at(55_000), cues), false)
	assert.equal(agrees(at(55_000), []), true, 'no reference: nothing to say')
	assert.equal(agrees([{ text: 'Aquí donde el mar reluce', startTimeMs: 33640 }, ...at(0).slice(1, 2)], cues), true, 'half the lines pair')
	assert.equal(agrees(['Aquí donde', 'Y sopla', 'Sobre una', 'Mirando'].map((text, i) => ({ text, startTimeMs: cues[i]!.ms })), cues), false, 'another text (a translation)')
	assert.equal(agrees([{ text: 'Look at the stars look how they shine for you', startTimeMs: 33700 }, ...at(0).slice(2)], cues), true, 'two lines joined')
})

