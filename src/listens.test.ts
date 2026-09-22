import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb } from './db.ts'
import { remember, type CTrack } from './catalog.ts'
import { _reset, announced, nowPlaying, scrobbled, streamed } from './listens.ts'
import * as stats from './stats.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-listens-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)

// un database di prima di questa versione: solo i totali
const old = new DatabaseSync(join(dir, 'ruscello.db'))
old.exec(`CREATE TABLE plays (user_id INTEGER NOT NULL, entity_id TEXT NOT NULL, play_count INTEGER NOT NULL DEFAULT 0,
	last_played INTEGER NOT NULL, PRIMARY KEY (user_id, entity_id));
	INSERT INTO plays VALUES (1, 'tr-1', 3, 1000), (1, 'al-9', 2, 1000);`)
old.close()
initDb(dir)
const user = createUser('prova', 'segreta', false)

const track = (n: number, artists: [string, string][], duration = 200): CTrack => ({
	id: `tr-${n}`,
	kind: 'track',
	deezerId: String(n),
	title: `Brano ${n}`,
	artist: artists[0]![1],
	artistId: artists[0]![0],
	album: 'Disco',
	albumId: 'al-1',
	duration,
	artists: artists.map(([id, name]) => ({ id, name }))
})
const A = track(1, [['ar-1', 'Salmo']])
const B = track(2, [['ar-1', 'Salmo'], ['ar-2', 'Sfera Ebbasta']])
remember(A)
remember(B)

const count = (source: string) =>
	(getDb().prepare('SELECT COUNT(*) AS n FROM listens WHERE user_id = ? AND source = ?').get(user.id, source) as { n: number }).n
const clear = () => {
	getDb().exec("DELETE FROM listens WHERE source != 'plays'")
	_reset()
}
const info = { quality: 'mp3_320', from: 'cache' as const }

test('i totali di prima diventano un ascolto per volta, una volta sola', () => {
	assert.equal(count('plays'), 3) // tr-1 x3; l'album non e' un brano
	initDb(dir)
	assert.equal(count('plays'), 3)
})

test('uno stream senza scrobble conta, se il brano e\' andato avanti abbastanza', () => {
	clear()
	streamed(user, A, { ...info, client: 'muto' }, 0)
	streamed(user, B, { ...info, client: 'muto' }, 101_000) // meta' di 200 s
	assert.equal(count('stream'), 1)
})

test('un brano saltato non conta, e nemmeno un seek', () => {
	clear()
	streamed(user, A, { ...info, client: 'muto' }, 0)
	streamed(user, A, { ...info, client: 'muto' }, 50_000) // Range sullo stesso brano
	streamed(user, B, { ...info, client: 'muto' }, 60_000)
	assert.equal(count('stream'), 0)
	assert.equal(nowPlaying(61_000)[0]?.trackId, 'tr-2')
})

test('chi manda "sto riproducendo" non passa al brano precaricato', () => {
	// Feishin: stream di A, annuncio di A, e a meta' lo stream di B in anticipo
	clear()
	streamed(user, A, { ...info, client: 'Feishin', quality: 'flac' }, 0)
	announced(user, A, 'Feishin', undefined, 1_000)
	streamed(user, B, { ...info, client: 'Feishin', quality: 'mp3_320' }, 90_000)
	assert.equal(nowPlaying(95_000)[0]?.trackId, 'tr-1')
	assert.equal(nowPlaying(95_000)[0]?.quality, 'flac')
	// quando B parte davvero lo dice l'annuncio, con la qualita' del suo stream
	announced(user, B, 'Feishin', undefined, 200_000)
	assert.equal(nowPlaying(201_000)[0]?.trackId, 'tr-2')
	assert.equal(nowPlaying(201_000)[0]?.quality, 'mp3_320')
	// messo in pausa a lungo e ripreso: torna in ascolto senza un nuovo annuncio,
	// e il brano dopo richiesto insieme resta un precaricamento
	streamed(user, B, { ...info, client: 'Feishin', quality: 'mp3_320' }, 2_000_000)
	streamed(user, A, { ...info, client: 'Feishin', quality: 'flac' }, 2_000_000)
	assert.equal(nowPlaying(2_001_000)[0]?.trackId, 'tr-2')
})

test('un brano ripreso a meta\' si vede a meta\'', () => {
	clear()
	streamed(user, A, { ...info, offset: 100 }, 1_000_000)
	const [p] = nowPlaying(1_010_000)
	assert.equal(p?.elapsed, 110)
	assert.equal(p?.start, 900_000)
	// finisce 100 s prima del brano intero
	assert.equal(nowPlaying(1_000_000 + 100_000 + 31_000).length, 0)
})

test('con lo scrobble conta lo scrobble, non lo stream', () => {
	clear()
	streamed(user, A, { ...info, client: 'bravo' }, 0)
	scrobbled(user.id, 'tr-1', undefined, 'bravo', 100_000)
	streamed(user, B, { ...info, client: 'bravo' }, 200_000)
	// e da adesso i suoi stream non contano da soli: B saltato dopo 150 s
	streamed(user, A, { ...info, client: 'bravo' }, 350_000)
	assert.equal(count('scrobble'), 1)
	assert.equal(count('stream'), 0)
})

test('un featuring conta per tutti e due gli artisti', () => {
	clear()
	scrobbled(user.id, 'tr-2', 1_700_000_000_000, 'bravo', 1_700_000_000_000)
	const artists = stats.top(stats.load(user.id).filter((l) => l.dated), 'artist')
	assert.deepEqual(artists.map((a) => [a.name, a.listens]).sort(), [['Salmo', 1], ['Sfera Ebbasta', 1]])
})

test('gli ascolti ricostruiti contano in "sempre", non in un periodo', () => {
	clear()
	getDb().exec(`UPDATE listens SET at = ${Date.now()} WHERE source = 'plays'`)
	scrobbled(user.id, 'tr-2', undefined, 'bravo')
	const all = stats.load(user.id)
	assert.equal(stats.within(all, 'all').length, 4)
	assert.equal(stats.within(all, '7d').length, 1)
	assert.equal(stats.recent(all).length, 2) // i tre ricostruiti diventano uno
})

test('settimane da lunedi\', giorni nel fuso di Roma', () => {
	assert.equal(stats.weekOf('2026-09-20'), '2026-09-14') // domenica
	assert.equal(stats.weekOf('2026-09-21'), '2026-09-21')
	// le 23:30 UTC del 21 sono gia' il 22 a Roma
	assert.equal(stats.local(Date.UTC(2026, 8, 21, 23, 30)).day, '2026-09-22')
})

test('il CSV mette tra virgolette quello che serve', () => {
	assert.equal(stats.toCsv([{ a: 'x, y', b: 'di "lui"' }]), 'a,b\n"x, y","di ""lui"""\n')
})
