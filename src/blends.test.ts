import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, initDb } from './db.ts'
import { accept, blendCards, invite, inviteOf, leave, tasteMatch } from './blends.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-blend-'))
initSecrets(dir)
initDb(dir)
const a = createUser('anna', 'x'.repeat(12), false)
const b = createUser('bruno', 'x'.repeat(12), false)

test('a Blend exists only once the invited one accepts, and leaving ends it for both', () => {
	const token = invite(a.id)!
	assert.equal(invite(a.id), token, 'the open invite again, not a new one')
	assert.equal(blendCards(a.id).length, 0, 'nothing before accepting')
	assert.deepEqual(inviteOf(token, b.id), { from: { name: 'anna', avatar: null }, mine: false })
	assert.equal(accept(token, a.id), undefined, 'not one\'s own')
	const id = accept(token, b.id)!
	assert.match(id, /^mx-blend-\d+$/)
	assert.equal(accept(token, b.id), undefined, 'the link is used up')
	assert.equal(inviteOf(token, b.id), undefined)
	assert.deepEqual(blendCards(a.id).map((c) => c.name), ['bruno'])
	assert.deepEqual(blendCards(b.id).map((c) => c.name), ['anna'])
	// a second invite between the same two gives the same Blend
	assert.equal(accept(invite(a.id)!, b.id), id)
	assert.equal(blendCards(a.id).length, 1)
	assert.equal(leave(id, b.id), true)
	assert.equal(blendCards(a.id).length, 0)
	assert.equal(inviteOf('../../etc', b.id), undefined)
})

test('taste match: the same artists 100, none in common 0', () => {
	const x = new Map([['ar-1', 3], ['ar-2', 1]])
	assert.equal(tasteMatch(x, new Map(x)), 100)
	assert.equal(tasteMatch(x, new Map([['ar-9', 5]])), 0)
	const half = tasteMatch(x, new Map([['ar-2', 1], ['ar-3', 3]]))
	assert.ok(half > 0 && half < 100)
})
