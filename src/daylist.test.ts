import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb } from './db.ts'
import { decadeOf, moodOf, partAt } from './daylist.ts'

initDb(mkdtempSync(join(tmpdir(), 'daylist-')))

test('daylist: the time of day, its hours past midnight, and measured words only', () => {
	const starts = { earlyMorning: 5, morning: 8, afternoon: 12, evening: 17, night: 21, lateNight: 1 }
	assert.equal(partAt(14, starts).part, 'afternoon')
	assert.equal(partAt(0, starts).part, 'night', 'midnight is still the night')
	assert.deepEqual([...partAt(22, starts).hours], [21, 22, 23, 0])
	assert.equal(partAt(3, starts).part, 'lateNight')
	assert.equal(partAt(5, starts).part, 'earlyMorning')

	assert.equal(moodOf([{ bpm: 128, gain: -7 }, { bpm: 124, gain: -8 }]), 'upbeat')
	assert.equal(moodOf([{ bpm: 80, gain: -9 }, { bpm: 0, gain: -10 }]), 'chill')
	assert.equal(moodOf([{ bpm: 105, gain: -10 }]), undefined, 'in between: no word')
	assert.equal(moodOf([{ bpm: 0, gain: -7 }]), undefined, 'no tempo: no word')

	const now = Date.UTC(2026, 11, 12)
	assert.equal(decadeOf([1994, 1997, 1999, 2021], now), 1990)
	assert.equal(decadeOf([2024, 2025, 2023], now), undefined, 'this decade is not a word')
	assert.equal(decadeOf([1985, 1995, 2005], now), undefined, 'no decade wins')
})
