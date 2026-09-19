import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLrc } from './lyrics.ts'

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
