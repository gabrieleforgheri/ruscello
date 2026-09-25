import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DeezerFormat } from 'lucida/streamers/deezer/parse.js'
import { candidates, expected } from './deezer.ts'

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

test('lo stream passa prima dal gruppo giusto, in round robin, poi dagli altri', () => {
	const acc = (id: number, ...formats: DeezerFormat[]) => ({ id, formats: new Set(formats) }) as never
	const flac = acc(1, DeezerFormat.MP3_320, DeezerFormat.FLAC)
	const p320 = acc(2, DeezerFormat.MP3_320)
	const free1 = acc(3)
	const free2 = acc(4)
	const pool = [flac, free1, p320, free2]
	const ids = (q?: Parameters<typeof candidates>[0]) => candidates(q, pool).map((p) => p.id)
	for (let i = 0; i < 4; i++) {
		const f = ids('flac')
		assert.equal(f[0], 1, 'FLAC: solo uno ce l ha, sempre lui per primo')
		const hi = ids('mp3_320')
		assert.deepEqual(hi.slice(0, 2).sort(), [1, 2], '320: prima i premium')
		const lo = ids('mp3_128')
		assert.deepEqual(lo.slice(0, 2).sort(), [3, 4], '128: prima i free')
		assert.deepEqual(lo.slice(2).sort(), [1, 2], 'poi i premium')
	}
	// il round robin gira dentro il gruppo
	const firsts = new Set(Array.from({ length: 4 }, () => ids('mp3_128')[0]))
	assert.deepEqual([...firsts].sort(), [3, 4])
})
