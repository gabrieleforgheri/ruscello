import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange } from './sorting.ts'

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
