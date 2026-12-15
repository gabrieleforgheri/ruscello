import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { initSecrets } from './secrets.ts'
import { createUser, getDb, initDb, setSetting } from './db.ts'
import { remember, type CTrack } from './catalog.ts'
import { _reset, announced, history, nowPlaying, recordListen, reported, streamed } from './listens.ts'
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

test('a song saved ahead (ahead=1) is not playing, even from a client that never announced', () => {
	clear()
	streamed(user, A, { ...info, client: 'yG Music' }, 0)
	streamed(user, B, { ...info, client: 'yG Music', ahead: true }, 5_000)
	assert.equal(nowPlaying(6_000)[0]?.trackId, 'tr-1')
	streamed(user, A, { ...info, client: 'yG Music' }, 101_000)
	assert.equal(count('stream'), 0)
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

test('ogni client con la stessa regola: conta quanto ha suonato, non lo scrobble', () => {
	// Arpeggi: annuncio, stream precaricato del brano dopo, niente scrobble finale
	clear()
	announced(user, A, 'Arpeggi', undefined, 0)
	streamed(user, B, { ...info, client: 'Arpeggi' }, 5_000)
	announced(user, B, 'Arpeggi', undefined, 100_000) // A e' andato avanti 100 s
	announced(user, A, 'Arpeggi', undefined, 130_000) // B saltato dopo 30 s
	assert.equal(count('stream'), 1)
	assert.equal(nowPlaying(131_000)[0]?.trackId, 'tr-1')
})

test('con reportPlayback le pause non contano, e la ripresa continua lo stesso ascolto', () => {
	clear()
	announced(user, A, 'Arpeggi', undefined, 0)
	reported(user, A, 39_000, 'paused', 'Arpeggi', undefined, 39_000)
	assert.equal(nowPlaying(40_000).length, 0) // in pausa non e' "in ascolto ora"
	// dieci minuti dopo riprende: 39 s gia' sentiti piu' 70 s fanno meta'
	reported(user, A, 39_000, 'playing', 'Arpeggi', undefined, 600_000)
	assert.equal(nowPlaying(610_000)[0]?.elapsed, 49)
	reported(user, A, 100_000, 'stopped', 'Arpeggi', undefined, 661_000)
	assert.equal(count('stream'), 1)
	// fermo dopo 39 s e basta: non conta
	clear()
	reported(user, B, 0, 'playing', 'Arpeggi', undefined, 0)
	reported(user, B, 39_000, 'stopped', 'Arpeggi', undefined, 39_000)
	assert.equal(count('stream'), 0)
})

test('la soglia si cambia dalle impostazioni', () => {
	clear()
	setSetting('scrobbleAfterPercent', '90')
	streamed(user, A, { ...info, client: 'muto' }, 0)
	streamed(user, B, { ...info, client: 'muto' }, 150_000) // 75% di 200 s: poco
	assert.equal(count('stream'), 0)
	setSetting('scrobbleAfterMinutes', '1')
	streamed(user, A, { ...info, client: 'muto' }, 211_000) // B 61 s: basta il minuto
	assert.equal(count('stream'), 1)
	setSetting('scrobbleAfterPercent', '50')
	setSetting('scrobbleAfterMinutes', '4')
})

test('un featuring conta per tutti e due gli artisti', () => {
	clear()
	recordListen(user.id, 'tr-2', 1_700_000_000_000, 'stream')
	const artists = stats.top(stats.load(user.id).filter((l) => l.dated), 'artist')
	assert.deepEqual(artists.map((a) => [a.name, a.listens]).sort(), [['Salmo', 1], ['Sfera Ebbasta', 1]])
})

test('gli ascolti ricostruiti contano in "sempre", non in un periodo', () => {
	clear()
	getDb().exec(`UPDATE listens SET at = ${Date.now()} WHERE source = 'plays'`)
	recordListen(user.id, 'tr-2', Date.now(), 'stream')
	const all = stats.load(user.id)
	assert.equal(stats.within(all, 'all').length, 4)
	assert.equal(stats.within(all, '7d').length, 1)
	assert.equal(stats.recent(all).length, 2) // i tre ricostruiti diventano uno
})

test('periodi: oggi per ora, e uno scelto fra due date', () => {
	const now = Date.UTC(2026, 8, 22, 12) // le 14 a Roma
	assert.deepEqual(stats.period('today', now), { range: 'today', from: '2026-09-22', to: '2026-09-22', step: 'hour' })
	// le date al contrario si raddrizzano, e la grana segue la lunghezza
	assert.equal(stats.period('2026-09-10..2026-09-01', now)?.range, '2026-09-01..2026-09-10')
	assert.equal(stats.period('2026-09-01..2026-09-10', now)?.step, 'day')
	assert.equal(stats.period('2025-01-01..2026-09-10', now)?.step, 'week')
	assert.equal(stats.period('2026-02-31..2026-03-01', now), undefined) // un giorno che non esiste
	assert.equal(stats.period('boh', now), undefined)

	const at = (iso: string) => ({ at: Date.parse(iso), dated: true, ...stats.local(Date.parse(iso)), track: { duration: 60 } }) as stats.Listen
	const ls = [at('2026-09-21T22:30:00Z'), at('2026-09-22T08:10:00Z'), at('2026-09-22T08:50:00Z'), at('2026-08-01T10:00:00Z')]
	// le 22:30 UTC del 21 sono gia' il 22 a Roma
	const today = stats.within(ls, stats.period('today', now)!, now)
	assert.equal(today.length, 3)
	const hours = stats.pulse(today, 'hour', '2026-09-22', '2026-09-22')
	assert.equal(hours.length, 24)
	assert.deepEqual(hours.filter((h) => h.listens).map((h) => [h.bucket, h.listens]), [['2026-09-22 00', 1], ['2026-09-22 10', 2]])
	assert.equal(stats.within(ls, '2026-08-01..2026-08-31', now).length, 1)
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

test('Recently played: own listens, newest first, without the rebuilt ones', () => {
	const u = createUser('storia', 'segreta', false)
	const other = createUser('altra-storia', 'segreta', false)
	const add = (userId: number, id: string, at: number, source = 'stream') => getDb().prepare('INSERT INTO listens (user_id, entity_id, at, source) VALUES (?, ?, ?, ?)').run(userId, id, at, source)
	add(u.id, 'tr-1', 1000)
	add(u.id, 'tr-2', 3000)
	add(u.id, 'tr-3', 2000, 'plays')
	add(other.id, 'tr-9', 5000)
	assert.deepEqual(history(u.id, 10).map((r) => [r.id, r.at]), [['tr-2', 3000], ['tr-1', 1000]])
	assert.deepEqual(history(u.id, 1).map((r) => r.id), ['tr-2'])
})

test('a private session shows in "listening now" but never becomes a listen', () => {
	clear()
	streamed(user, A, { ...info, client: 'yG', private: true }, 0)
	assert.ok(nowPlaying(50_000).some((p) => p.trackId === A.id))
	streamed(user, B, { ...info, client: 'yG', private: true }, 150_000)
	assert.equal(count('stream'), 0)
	reported(user, B, 0, 'starting', 'yG2', undefined, 200_000, true)
	reported(user, B, 190_000, 'stopped', 'yG2', undefined, 390_000, true)
	assert.equal(count('stream'), 0)
	// the same without it counts
	reported(user, A, 0, 'starting', 'yG3', undefined, 400_000)
	reported(user, A, 150_000, 'stopped', 'yG3', undefined, 550_000)
	assert.equal(count('stream'), 1)
})

test('the listens kept in memory follow the database', () => {
	clear()
	recordListen(user.id, 'tr-1', 1_700_000_000_000, 'stream')
	const before = stats.load()
	assert.equal(stats.load(), before, 'nothing changed: the same list')
	remember({ ...track(1, [['1', 'Altro']]), title: 'Nuovo titolo' })
	recordListen(user.id, 'tr-1', 1_700_000_100_000, 'stream')
	const after = stats.load(user.id).filter((l) => l.dated)
	assert.equal(after.length, 2)
	assert.ok(after.every((l) => l.track.title === 'Nuovo titolo'), 'a song whose data changed is read again')
	getDb().prepare('DELETE FROM listens WHERE at = ?').run(1_700_000_100_000)
	recordListen(user.id, 'tr-1', 1_700_000_200_000, 'stream')
	assert.equal(stats.load().filter((l) => l.dated).at(-1)!.at, 1_700_000_200_000, 'same count and id, another listen')
})
