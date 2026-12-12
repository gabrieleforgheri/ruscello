import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listeningPlace, soundStatus } from './wrapped.ts'

test('sound status: the first rule that holds', () => {
	const th = { married: 0.25, situationship: 0.35, serial: 0.7, single: 0.6, complicated: 60 }
	const base = { loyalty: 0.1, repeat: 0.1, once: 0.3, switches: 1, months: 10, genres: 20, topShare: 0.1 }
	assert.deepEqual(soundStatus({ ...base, loyalty: 0.33 }, th), { key: 'married', figure: 33 })
	assert.equal(soundStatus({ ...base, repeat: 0.4 }, th).key, 'situationship')
	assert.deepEqual(soundStatus({ ...base, switches: 8 }, th), { key: 'serial', figure: 8 })
	assert.equal(soundStatus({ ...base, once: 0.7 }, th).key, 'single')
	assert.equal(soundStatus({ ...base, genres: 80 }, th).key, 'complicated')
	assert.deepEqual(soundStatus(base, th), { key: 'steady', figure: 10 })
})

test('listening place: the busiest part of the day, and the weekend', () => {
	const at = (h: number) => Array.from({ length: 24 }, (_, i) => (i === h ? 100 : 1))
	assert.equal(listeningPlace(at(2), 0.2), 'night')
	assert.equal(listeningPlace(at(8), 0.2), 'commute')
	assert.equal(listeningPlace(at(15), 0.2), 'desk')
	assert.equal(listeningPlace(at(15), 0.6), 'kitchen')
	assert.equal(listeningPlace(at(21), 0.2), 'couch')
	assert.equal(listeningPlace(at(21), 0.6), 'dawn')
})
