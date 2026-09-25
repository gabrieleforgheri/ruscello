import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DeezerFormat } from 'lucida/streamers/deezer/parse.js'
import { expected } from './deezer.ts'

const data = { FILESIZE_FLAC: '30000000', FILESIZE_MP3_320: '9000000', FILESIZE_MP3_128: '3600000' }

test('la qualita dichiarata e quella che lucida consegnera', () => {
	assert.deepEqual(expected(new Set([DeezerFormat.MP3_320, DeezerFormat.FLAC]), data), { quality: 'flac', size: 30000000 })
	assert.deepEqual(expected(new Set([DeezerFormat.MP3_320]), data), { quality: 'mp3_320', size: 9000000 })
	// account free: nessun formato in piu', esce il 128 anche se si chiedeva FLAC
	assert.deepEqual(expected(new Set(), data), { quality: 'mp3_128', size: 3600000 })
	// un brano senza FLAC su un premium scende al 320
	assert.equal(expected(new Set([DeezerFormat.FLAC, DeezerFormat.MP3_320]), { ...data, FILESIZE_FLAC: '0' }).quality, 'mp3_320')
	// senza i dati del brano decide l'account, e la dimensione non si sa
	const blind = expected(new Set([DeezerFormat.MP3_320]))
	assert.equal(blind.quality, 'mp3_320')
	assert.ok(!(blind.size! > 0))
})
