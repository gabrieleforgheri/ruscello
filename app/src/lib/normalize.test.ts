import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeFactor } from './normalize.ts'

test('normalization turns loud songs down more than quiet ones, never up', () => {
	const loud = normalizeFactor(-12.8, 'normal')
	const quiet = normalizeFactor(-4, 'normal')
	assert.ok(loud < quiet)
	assert.ok(Math.abs(loud - 10 ** (-8.8 / 20)) < 1e-9)
	assert.equal(normalizeFactor(0, 'loud'), 1)
	assert.ok(normalizeFactor(-10, 'quiet') < normalizeFactor(-10, 'normal'))
	assert.equal(normalizeFactor(undefined, 'normal'), normalizeFactor(-9, 'normal'))
})
