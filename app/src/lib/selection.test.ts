import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moveMany, pick } from './selection.ts'

const none = { shiftKey: false, metaKey: false, ctrlKey: false }
const shift = { ...none, shiftKey: true }
const cmd = { ...none, metaKey: true }
const list = (s: Set<number>) => [...s].sort((a, b) => a - b)

test('a click selects only that row', () => {
	const r = pick(new Set([1, 2]), 1, 5, none)
	assert.deepEqual(list(r.sel), [5])
	assert.equal(r.anchor, 5)
})

test('Shift+click selects the range from the anchor, both ways', () => {
	assert.deepEqual(list(pick(new Set([2]), 2, 5, shift).sel), [2, 3, 4, 5])
	assert.deepEqual(list(pick(new Set([5]), 5, 2, shift).sel), [2, 3, 4, 5])
	// the anchor stays, so a second Shift+click redraws the range from it
	const r = pick(new Set([2, 3, 4, 5]), 2, 3, shift)
	assert.deepEqual(list(r.sel), [2, 3])
	assert.equal(r.anchor, 2)
	// without an anchor it is a plain click
	assert.deepEqual(list(pick(new Set(), -1, 4, shift).sel), [4])
})

test('Cmd/Ctrl+click adds or removes one row', () => {
	assert.deepEqual(list(pick(new Set([1]), 1, 3, cmd).sel), [1, 3])
	assert.deepEqual(list(pick(new Set([1, 3]), 3, 1, { ...none, ctrlKey: true }).sel), [3])
})

test('dragging rows moves them together, in order, before the target', () => {
	const l = ['a', 'b', 'c', 'd', 'e']
	assert.deepEqual(moveMany(l, [3], 1), ['a', 'd', 'b', 'c', 'e'])
	assert.deepEqual(moveMany(l, [0], 5), ['b', 'c', 'd', 'e', 'a'])
	assert.deepEqual(moveMany(l, [4, 1], 3), ['a', 'c', 'b', 'e', 'd'])
	assert.deepEqual(moveMany(l, [1, 2], 0), ['b', 'c', 'a', 'd', 'e'])
	// dropped on itself: nothing changes
	assert.deepEqual(moveMany(l, [2], 2), l)
	assert.deepEqual(moveMany(l, [2], 3), l)
})
