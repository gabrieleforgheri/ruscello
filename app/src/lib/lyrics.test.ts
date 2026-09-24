import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeLine, isSynced } from './lyrics.ts'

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
