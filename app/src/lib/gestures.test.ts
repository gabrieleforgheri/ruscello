import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settled, shifting } from './gestures.ts'

test('il secondo tocco di un doppio tocco su una lista che si accorcia non conta', () => {
	assert.equal(shifting(10_000), true, 'il primo toglie')
	assert.equal(shifting(10_250), false, 'il secondo, 250 ms dopo, no')
	assert.equal(settled(10_300), false, 'nemmeno un tocco per suonare la riga salita')
	assert.equal(settled(10_450), true)
	assert.equal(shifting(10_600), true, 'chi aspetta la riga dopo la toglie')
})
