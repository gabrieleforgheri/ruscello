import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, initDb } from './db.ts'
import { create, replace, trackIds, update } from './playlists.ts'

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
