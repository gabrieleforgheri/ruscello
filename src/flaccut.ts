/** A FLAC that starts at a given instant, without re-encoding: a new `fLaC` + STREAMINFO in
 *  front of the frames from the one that holds that instant on.
 *
 *  For players that cannot seek in a FLAC. AVPlayer (yG Music native) plays seconds earlier
 *  than it says after a seek, but it plays a file cut like this from its first frame to the
 *  sample (measured 11/10/2026), so the native app asks for the stream already cut
 *  (`stream?timeOffset=`) instead of seeking. */

/** Up to `length` bytes from `start`; fewer only at the end of the file. */
export type ReadAt = (start: number, length: number) => Promise<Buffer>

export type Cut = {
	/** `fLaC` and the STREAMINFO for what is left of the song */
	header: Buffer
	/** offset in the original file of the first frame served */
	from: number
	/** the sample that frame starts with: the stream starts here, at or just before the instant asked */
	startSample: number
	sampleRate: number
}

const WINDOW = 1 << 18

function crc8(b: Buffer, start: number, end: number) {
	let c = 0
	for (let i = start; i < end; i++) {
		c ^= b[i]!
		for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff
	}
	return c
}

/** The sample the frame at `pos` starts with, or undefined when no frame starts there. The
 *  sync code also turns up inside the audio: the header's own CRC tells a real frame. */
function frameStart(b: Buffer, pos: number, blockSize: number): number | undefined {
	// 14 bits of sync, a reserved zero, and the blocking strategy: only fixed blocks (0)
	if (pos + 16 > b.length || b[pos] !== 0xff || b[pos + 1] !== 0xf8) return undefined
	let i = pos + 4
	// the frame number, coded like UTF-8
	const x = b[i]!
	let frame = x
	if (x >= 0x80) {
		let n = 0
		while (x & (0x80 >> n)) n++
		if (n < 2 || n > 7) return undefined
		frame = x & (0x7f >> n)
		for (let k = 1; k < n; k++) {
			if ((b[i + k]! & 0xc0) !== 0x80) return undefined
			frame = frame * 64 + (b[i + k]! & 0x3f)
		}
		i += n
	} else i += 1
	// a block size or a sample rate written out at the end of the header
	const size = b[pos + 2]! >> 4
	const rate = b[pos + 2]! & 0x0f
	i += (size === 6 ? 1 : size === 7 ? 2 : 0) + (rate === 12 ? 1 : rate === 13 || rate === 14 ? 2 : 0)
	return crc8(b, pos, i) === b[i] ? frame * blockSize : undefined
}

/** Where to cut so that the stream starts with the frame holding the instant `ms`.
 *  undefined when it cannot be done (not a FLAC, variable block size, instant past the end):
 *  the caller must fail the request, never serve the whole file as if it were cut. */
export async function cutFlac(readAt: ReadAt, size: number, ms: number): Promise<Cut | undefined> {
	if ((await readAt(0, 4)).toString('latin1') !== 'fLaC') return undefined
	let pos = 4
	let info: Buffer | undefined
	let seek: Buffer | undefined
	for (;;) {
		const head = await readAt(pos, 4)
		if (head.length < 4) return undefined
		const type = head[0]! & 0x7f
		const length = head.readUIntBE(1, 3)
		if (type === 0) info = await readAt(pos + 4, 34)
		// a seek table of a megabyte would be 58 000 points: beyond that it is not one
		if (type === 3 && length <= 1 << 20) seek = await readAt(pos + 4, length)
		pos += 4 + length
		if (pos >= size) return undefined
		if (head[0]! & 0x80) break
	}
	if (!info || info.length < 34) return undefined
	const first = pos
	const blockSize = info.readUInt16BE(0)
	if (blockSize < 16 || blockSize !== info.readUInt16BE(2)) return undefined
	const packed = info.readBigUInt64BE(10)
	const sampleRate = Number(packed >> 44n)
	const total = Number(packed & 0xfffffffffn)
	if (!sampleRate || !(ms >= 0)) return undefined
	// integer maths, the same the client does to know where its stream really starts
	const want = Math.floor(Math.floor((ms * sampleRate) / 1000) / blockSize)
	if (total && want * blockSize >= total) return undefined

	// the nearest seek point at or before that frame, then frame by frame
	let frame = 0
	let at = first
	for (let k = 0; seek && k + 18 <= seek.length; k += 18) {
		const sample = seek.readBigUInt64BE(k)
		if (sample === 0xffffffffffffffffn) continue
		const f = Number(sample) / blockSize
		if (Number.isInteger(f) && f <= want && f >= frame) {
			frame = f
			at = first + Number(seek.readBigUInt64BE(k + 8))
		}
	}
	let base = at
	let buf = await readAt(base, WINDOW)
	let cur = 0
	if (frameStart(buf, cur, blockSize) !== frame * blockSize) return undefined
	const next = () => {
		for (let q = buf.indexOf(0xff, cur + 2); q >= 0 && q + 16 <= buf.length; q = buf.indexOf(0xff, q + 1))
			if (frameStart(buf, q, blockSize) === (frame + 1) * blockSize) return q
		return -1
	}
	while (frame < want) {
		let q = next()
		if (q < 0) {
			// the next frame is past the window: a new one, from the frame we are on
			if (base + buf.length >= size) return undefined
			base += cur
			cur = 0
			buf = await readAt(base, WINDOW)
			q = next()
			if (q < 0) return undefined
		}
		cur = q
		frame++
	}

	const startSample = frame * blockSize
	const streamInfo = Buffer.from(info.subarray(0, 34))
	streamInfo.writeBigUInt64BE((packed & ~0xfffffffffn) | BigInt(total ? total - startSample : 0), 10)
	// the MD5 is of the whole song: zero means "not given"
	streamInfo.fill(0, 18, 34)
	return {
		header: Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x80, 0, 0, 34]), streamInfo]),
		from: base + cur,
		startSample,
		sampleRate
	}
}

/** The original file's bytes, `start` to `end` included. */
export type Read = (start: number, end: number) => AsyncIterable<Buffer | string>

/** Size of the cut file: its header, then the original from the cut on. */
export const cutSize = (cut: Cut, size: number) => cut.header.length + size - cut.from

/** Bytes `start` to `end` (included) of the cut file. */
export async function* cutBytes(cut: Cut, read: Read, start: number, end: number): AsyncGenerator<Buffer> {
	const head = cut.header.length
	if (start < head) yield cut.header.subarray(start, Math.min(end + 1, head))
	if (end >= head) for await (const chunk of read(cut.from + Math.max(start, head) - head, cut.from + end - head)) yield chunk as Buffer
}

export const _test = { crc8, frameStart }
