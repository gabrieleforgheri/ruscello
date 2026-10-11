import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { cutFlac, _test, type ReadAt } from './flaccut.ts'
import { _test as stream } from './subsonic/index.ts'

const RATE = 44100
const BLOCK = 4096

/** A FLAC as far as the cut cares: real metadata and frame headers, noise for audio. The noise
 *  is seeded with sync codes, as real audio has them. */
function fakeFlac(frames: number, { seekEvery = 0, picture = 0 } = {}) {
	const body: Buffer[] = []
	const offsets: number[] = []
	let at = 0
	for (let f = 0; f < frames; f++) {
		const number = f < 0x80 ? [f] : f < 0x800 ? [0xc0 | (f >> 6), 0x80 | (f & 0x3f)] : [0xe0 | (f >> 12), 0x80 | ((f >> 6) & 0x3f), 0x80 | (f & 0x3f)]
		const head = Buffer.from([0xff, 0xf8, 0xc9, 0x18, ...number])
		const audio = Buffer.alloc(900 + ((f * 37) % 300))
		for (let i = 0; i < audio.length; i++) audio[i] = (i * 7 + f * 13) & 0xff
		// a false sync code, with a header that looks right but the wrong checksum
		Buffer.from([0xff, 0xf8, 0xc9, 0x18, ...number, 0x00]).copy(audio, 100)
		const frame = Buffer.concat([head, Buffer.from([_test.crc8(head, 0, head.length)]), audio])
		offsets.push(at)
		at += frame.length
		body.push(frame)
	}
	const info = Buffer.alloc(34)
	info.writeUInt16BE(BLOCK, 0)
	info.writeUInt16BE(BLOCK, 2)
	info.writeBigUInt64BE((BigInt(RATE) << 44n) | (1n << 41n) | (15n << 36n) | BigInt(frames * BLOCK), 10)
	info.fill(0xab, 18, 34)
	const block = (type: number, data: Buffer, last = false) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, data.length >> 16, (data.length >> 8) & 0xff, data.length & 0xff]), data])
	const meta = [block(0, info)]
	if (seekEvery) {
		const points = Buffer.alloc(18 * Math.ceil(frames / seekEvery))
		for (let f = 0, k = 0; f < frames; f += seekEvery, k += 18) {
			points.writeBigUInt64BE(BigInt(f * BLOCK), k)
			points.writeBigUInt64BE(BigInt(offsets[f]!), k + 8)
			points.writeUInt16BE(BLOCK, k + 16)
		}
		meta.push(block(3, points))
	}
	if (picture) meta.push(block(6, Buffer.alloc(picture, 0xff)))
	meta.push(block(4, Buffer.from('vendor'), true))
	const head = Buffer.concat([Buffer.from('fLaC'), ...meta])
	return { file: Buffer.concat([head, ...body]), first: head.length, offsets }
}

const reader = (file: Buffer): ReadAt & { calls: number } => {
	const read = (async (start: number, length: number) => {
		read.calls++
		return file.subarray(start, start + length)
	}) as ReadAt & { calls: number }
	read.calls = 0
	return read
}

test('the cut starts with the frame that holds the instant asked', async () => {
	const { file, first, offsets } = fakeFlac(400, { seekEvery: 108 })
	for (const ms of [0, 1, 92, 93, 5000, 20_000, 36_999]) {
		const cut = (await cutFlac(reader(file), file.length, ms))!
		const frame = Math.floor(Math.floor((ms * RATE) / 1000) / BLOCK)
		assert.equal(cut.startSample, frame * BLOCK, `${ms} ms`)
		assert.equal(cut.from, first + offsets[frame]!, `${ms} ms`)
		assert.equal(cut.sampleRate, RATE)
	}
})

test('the header is a FLAC of what is left: samples counted from the cut, no MD5', async () => {
	const { file } = fakeFlac(400, { seekEvery: 108 })
	const cut = (await cutFlac(reader(file), file.length, 10_000))!
	assert.equal(cut.header.length, 42)
	assert.equal(cut.header.subarray(0, 4).toString('latin1'), 'fLaC')
	assert.deepEqual([...cut.header.subarray(4, 8)], [0x80, 0, 0, 34])
	const packed = cut.header.readBigUInt64BE(18)
	assert.equal(Number(packed >> 44n), RATE)
	assert.equal(Number(packed & 0xfffffffffn), 400 * BLOCK - cut.startSample)
	assert.ok(cut.header.subarray(26, 42).every((x) => x === 0))
	// and the bytes served after it start with a real frame
	assert.equal(_test.frameStart(file, cut.from, BLOCK), cut.startSample)
})

test('without a seek table it walks from the first frame; a big picture is skipped unread', async () => {
	const { file, first, offsets } = fakeFlac(700, { picture: 600_000 })
	const read = reader(file)
	const cut = (await cutFlac(read, file.length, 60_000))!
	assert.equal(cut.from, first + offsets[645]!)
	// 700 frames of about 1 kB: a handful of windows, not one read per frame
	assert.ok(read.calls < 20, `${read.calls} reads`)
})

test('what cannot be cut is refused, never served whole', async () => {
	const { file } = fakeFlac(100, { seekEvery: 50 })
	// past the end
	assert.equal(await cutFlac(reader(file), file.length, 10_000), undefined)
	// not a FLAC
	assert.equal(await cutFlac(reader(Buffer.from('ID3\x04 and then an mp3, long enough to read')), 40, 1000), undefined)
	// variable block size
	const variable = Buffer.from(file)
	variable.writeUInt16BE(1152, 8)
	assert.equal(await cutFlac(reader(variable), variable.length, 1000), undefined)
	// a seek table that points nowhere
	const lying = Buffer.from(file)
	lying.writeBigUInt64BE(123n, 4 + 4 + 34 + 4 + 18 + 8)
	assert.equal(await cutFlac(reader(lying), lying.length, 8000), undefined)
})

test('stream?timeOffset answers like a file of its own: whole, ranges across the header, 416', async () => {
	const { file } = fakeFlac(400, { seekEvery: 108 })
	const cut = (await cutFlac(reader(file), file.length, 10_000))!
	const whole = Buffer.concat([cut.header, file.subarray(cut.from)])
	const source = (ext: string) => ({ ext, size: file.length, read: async function* (start: number, end: number) { yield file.subarray(start, end + 1) } })
	const app = express()
	app.get('/flac', (req, res) => stream.serveCut(req, res, source('flac'), 10_000))
	app.get('/mp3', (req, res) => stream.serveCut(req, res, source('mp3'), 10_000).catch((err) => res.status(500).end(String(err.message))))
	const server = app.listen(0, '127.0.0.1')
	await new Promise((ready) => server.once('listening', ready))
	const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	const get = async (path: string, range?: string) => {
		const res = await fetch(at + path, { headers: range ? { Range: range } : {} })
		return { res, body: Buffer.from(await res.arrayBuffer()) }
	}
	try {
		const all = await get('/flac')
		assert.equal(all.res.status, 200)
		assert.equal(all.res.headers.get('content-type'), 'audio/flac')
		assert.equal(all.res.headers.get('accept-ranges'), 'bytes')
		assert.ok(all.body.equals(whole))
		// AVPlayer's probe, a piece across the header and the audio, the tail, a suffix
		for (const [range, start, end] of [['bytes=0-1', 0, 1], ['bytes=40-45', 40, 45], ['bytes=5000-', 5000, whole.length - 1], ['bytes=-100', whole.length - 100, whole.length - 1]] as const) {
			const part = await get('/flac', range)
			assert.equal(part.res.status, 206, range)
			assert.equal(part.res.headers.get('content-range'), `bytes ${start}-${end}/${whole.length}`)
			assert.ok(part.body.equals(whole.subarray(start, end + 1)), range)
		}
		assert.equal((await get('/flac', `bytes=${whole.length}-`)).res.status, 416)
		assert.equal((await get('/flac', 'bytes=9-3')).res.status, 416)
		// anything but a FLAC is refused, not served from the start
		const mp3 = await get('/mp3')
		assert.equal(mp3.res.status, 500)
		assert.match(mp3.body.toString(), /solo FLAC/)
	} finally {
		server.close()
		server.closeAllConnections()
	}
})
