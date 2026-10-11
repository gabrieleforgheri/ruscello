import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb } from './db.ts'
import { lyricsFor, parseLrc } from './lyrics.ts'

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
