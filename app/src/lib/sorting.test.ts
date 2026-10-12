import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange, hasWords, topGenres } from './sorting.ts'
import type { Song } from './subsonic.ts'

const songs = [
	{ id: '1', title: 'Zeta', artist: 'Àlfa', album: 'Uno' },
	{ id: '2', title: 'alfa', artist: 'Beta', album: 'Due' },
	{ id: '3', title: 'Mezzo', artist: 'Gamma', album: 'Tre' }
]

test('ricerca senza accenti e maiuscole, su titolo artista e album', () => {
	assert.deepEqual(arrange(songs, 'custom', 'alfa').map((x) => x.song.id), ['1', '2'])
	assert.deepEqual(arrange(songs, 'custom', 'tre').map((x) => x.song.id), ['3'])
})

test('ordinamenti; l\'indice resta quello nella playlist', () => {
	assert.deepEqual(arrange(songs, 'title', '').map((x) => x.song.id), ['2', '3', '1'])
	assert.deepEqual(arrange(songs, 'added', '').map((x) => x.index), [2, 1, 0])
})

test('topGenres: none under min songs, the most common first, at most max', () => {
	const songs = ['Rap', 'Pop', 'Rap', undefined, 'Rock', 'Pop', 'Rap'].map((genre, i) => ({ id: String(i), title: '', genre }) as Song)
	assert.deepEqual(topGenres(songs, 8, 15), [])
	assert.deepEqual(topGenres(songs, 7, 15), ['Rap', 'Pop', 'Rock'])
	assert.deepEqual(topGenres(songs, 7, 2), ['Rap', 'Pop'])
})

test('hasWords: every word of the query, whatever accents, case and punctuation', () => {
	assert.ok(hasWords('Top 50 - Italia', 'top 50 italia'))
	assert.ok(hasWords('Top 50 - Italia Italy', 'TOP 50 italy'))
	assert.ok(hasWords('Radar delle novità', 'novita radar'))
	assert.ok(hasWords('Top 50 - Italia', 'top 50 ita'))
	assert.ok(!hasWords('Top 50 - Italia', 'top 50 francia'))
	assert.ok(!hasWords('Top 50 - Italia', ' - '))
})
