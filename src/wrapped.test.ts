import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb, setSetting, setUserPref } from './db.ts'
import { remember } from './catalog.ts'
import { listeningPlace, soundStatus, wrappedFor } from './wrapped.ts'

test('too few listens in the period: none at once, never "building" first', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'ruscello-wrapped-'))
	process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
	initSecrets(dir)
	initDb(dir)
	setSetting('wrappedMinListens', '2')
	setSetting('wrappedGenreArtists', '0') // no network
	const u = createUser('nuovo', 'segreta', false)
	remember({ id: 'tr-1', kind: 'track', deezerId: '1', title: 'Uno', artist: 'A', artistId: 'ar-1', album: 'B', albumId: 'al-1', duration: 200 })
	const listen = (day: string) => getDb().prepare("INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, 'tr-1', ?, 'stream')").run(u.id, Date.parse(`${day}T12:00:00Z`))
	const now = Date.parse('2026-12-15T12:00:00Z')
	for (let i = 0; i < 5; i++) listen('2026-12-01') // after the cutoff: they do not count
	assert.equal(wrappedFor(u.id, now), undefined)

	// a stored "none" of the versions before does not hold once there are enough
	setUserPref(u.id, 'wrapped:2026', JSON.stringify({ none: true, v: 2 }))
	listen('2026-05-01')
	listen('2026-05-02')
	assert.equal(wrappedFor(u.id, now), 'building')
	let w = wrappedFor(u.id, now)
	for (let i = 0; i < 100 && w === 'building'; i++) {
		await new Promise((ok) => setTimeout(ok, 20))
		w = wrappedFor(u.id, now)
	}
	assert.ok(w && w !== 'building')
	assert.equal(w.listens, 2)
})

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
