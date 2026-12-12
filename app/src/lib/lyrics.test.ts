import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeLine, fill, isSynced, pieces } from './lyrics.ts'

// gli stessi casi di LyricsSyncTests.swift in Navify
const lines = [{ start: 0, value: 'a' }, { start: 5000, value: 'b' }, { start: 12000, value: 'c' }]

test('la riga accesa segue il tempo del brano', () => {
	assert.equal(activeLine(lines, 0), 0)
	assert.equal(activeLine(lines, 4.9), 0)
	assert.equal(activeLine(lines, 5), 1)
	assert.equal(activeLine(lines, 11.9), 1)
	assert.equal(activeLine(lines, 12), 2)
	assert.equal(activeLine(lines, 500), 2)
})

test('i testi semplici non sono sincronizzati', () => {
	assert.equal(isSynced({ synced: false, line: [{ value: 'x' }, { value: 'y' }] }), false)
	assert.equal(isSynced({ synced: true, line: [{ value: 'x' }] }), false)
	assert.equal(isSynced({ synced: true, line: lines }), true)
})

test('a word-timed line keeps its gaps, and words fill over their time', () => {
	const line = { start: 1000, end: 3000, value: 'Ciao più su' }
	const ps = pieces(line, [
		{ start: 1000, end: 1400, value: 'Ciao', byteStart: 0, byteEnd: 3 },
		{ start: 1500, value: 'più', byteStart: 5, byteEnd: 8 },
		{ start: 2000, value: 'su', byteStart: 10, byteEnd: 11 }
	])
	assert.equal(ps.map((p) => p.text).join(''), 'Ciao più su')
	assert.deepEqual(ps.filter((p) => p.start !== undefined).map((p) => [p.text, p.end]), [['Ciao', 1400], ['più', 2000], ['su', 3000]])
	assert.equal(fill(ps[0]!, 900), 0)
	assert.equal(fill(ps[0]!, 1200), 0.5)
	assert.equal(fill(ps[0]!, 5000), 1)
	assert.equal(fill(ps[1]!, 1000), 0, 'a gap is never filled')
})
