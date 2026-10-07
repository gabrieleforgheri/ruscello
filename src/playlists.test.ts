import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, initDb } from './db.ts'
import { create, get, replace, shareKey, toSubsonic, trackIds, update } from './playlists.ts'
import { makeCtx } from './subsonic/entities.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-playlists-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)
const user = createUser('prova', 'segreta', false)
const ids = (n: number) => Array.from({ length: n }, (_, i) => `tr-${i + 1}`)

test('una riscrittura che fallisce a meta\' lascia la playlist com\'era', () => {
	// E' il guasto di DAMN: cancellati i brani, reinseriti i primi 80, poi un
	// errore ("database is locked") e 163 brani persi. Qui l'errore lo provoca
	// un id nullo in mezzo alla lista, che viola il NOT NULL.
	const id = create(user, 'integra', ids(100))
	const broken = [...ids(49), null as unknown as string, ...ids(50)]
	assert.throws(() => replace(id, user, undefined, broken))
	assert.deepEqual(trackIds(Number(id)), ids(100))
})

test('aggiungere e togliere restano corretti dentro la transazione', () => {
	const id = create(user, 'modifiche', ids(5))
	update(id, user, { add: ['tr-99'] })
	update(id, user, { removeIndexes: [0, 2] })
	assert.deepEqual(trackIds(Number(id)), ['tr-2', 'tr-4', 'tr-5', 'tr-99'])
})

test('a private playlist opens for another user only with its share key', () => {
	const other = createUser('altro', 'segreta', false)
	const id = create(user, 'privata', ids(3))
	const own = get(id, user)!.playlist
	const key = shareKey(own)
	assert.equal(get(id, other), undefined)
	assert.equal(get(id, other, 'sbagliata'), undefined)
	assert.equal(get(id, other, key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')), undefined)
	// the key of one playlist does not open another
	const second = create(user, 'seconda', ids(1))
	assert.equal(get(second, other, key), undefined)
	assert.equal(get(id, other, key)?.playlist.id, Number(id))
	// the key travels only to the owner
	assert.equal((toSubsonic(own, makeCtx(user.id)) as { chiave?: string }).chiave, key)
	assert.equal((toSubsonic(own, makeCtx(other.id)) as { chiave?: string }).chiave, undefined)
})
