import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, initDb } from './db.ts'
import { sameTrack } from './catalog.ts'
import { importsOf, startImport } from './imports.ts'
import { trackIds } from './playlists.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-import-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

test('stessa canzone: versioni, feat. ed elenchi di artisti si riconoscono', () => {
	assert.ok(sameTrack({ title: 'Come Together - Remastered 2009', artist: 'The Beatles' }, { title: 'Come Together (Remastered 2009)', artist: 'The Beatles' }))
	assert.ok(sameTrack({ title: 'So Good (feat. Kendrick Lamar)', artist: 'Jhené Aiko' }, { title: 'So Good', artist: 'Jhene Aiko' }))
	assert.ok(sameTrack({ title: 'Sweet Dreams (Are Made of This)', artist: 'Eurythmics, Annie Lennox, Dave Stewart' }, { title: 'Sweet Dreams (Are Made of This) (Remastered)', artist: 'Eurythmics' }))
	assert.ok(sameTrack({ title: 'September', artist: 'Earth, Wind & Fire' }, { title: 'September', artist: 'Earth, Wind & Fire' }))
	// Spotify's charts: the guest in the title without brackets
	assert.ok(sameTrack({ title: 'Ne vale la pena feat. Sayf', artist: '22simba, Sayf' }, { title: 'Ne vale la pena', artist: '22simba' }))
	assert.ok(!sameTrack({ title: 'Stay with Me', artist: 'Sam Smith' }, { title: 'Stay', artist: 'Sam Smith' }))
})

test('canzone diversa: meglio non trovata che sbagliata', () => {
	assert.ok(!sameTrack({ title: 'Yesterday', artist: 'The Beatles' }, { title: 'Yesterday', artist: 'Karaoke Hits Band' }))
	assert.ok(!sameTrack({ title: 'Help!', artist: 'The Beatles' }, { title: 'Yesterday', artist: 'The Beatles' }))
})

test('un import in sottofondo: playlist coi trovati, elenco dei mancanti', async () => {
	const user = createUser('importatore', 'x', false)
	const job = startImport(user, 'Dalla radio', {
		tracks: [
			{ title: 'Uno', artist: 'A' },
			{ title: 'Due', artist: 'B' },
			{ title: 'Tre', artist: 'C' }
		]
	}, async (t) => (t.title === 'Due' ? undefined : { id: `tr-${t.title}` }))
	assert.equal(job.state, 'in corso')
	await new Promise((r) => setTimeout(r, 20))
	const [fatto] = importsOf(user.id)
	assert.equal(fatto!.state, 'fatta')
	assert.equal(fatto!.found, 2)
	assert.deepEqual(fatto!.missing.map((t) => t.title), ['Due'])
	assert.deepEqual(trackIds(Number(fatto!.playlistId)), ['tr-Uno', 'tr-Tre'])
})

test('nessun brano trovato: niente playlist vuota, un errore', async () => {
	const user = createUser('sfortunato', 'x', false)
	startImport(user, 'Niente', { tracks: [{ title: 'X', artist: 'Y' }] }, async () => undefined)
	await new Promise((r) => setTimeout(r, 20))
	assert.equal(importsOf(user.id)[0]!.state, 'errore')
	assert.equal(importsOf(user.id)[0]!.playlistId, undefined)
})
