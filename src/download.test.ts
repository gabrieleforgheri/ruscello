import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { read, type Download } from './download.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-dl-'))

/** Un download finto che si puo' far avanzare a mano. */
function fake(path: string, size?: number) {
	let wake: (() => void)[] = []
	const dl: Download = {
		key: 'k',
		quality: 'mp3_320',
		ext: 'mp3',
		size,
		written: 0,
		done: false,
		path,
		wait: () => new Promise<void>((r) => wake.push(r))
	}
	writeFileSync(path, Buffer.alloc(0))
	return {
		dl,
		push(bytes: Buffer) {
			appendFileSync(path, bytes)
			dl.written += bytes.length
			wake.splice(0).forEach((w) => w())
		},
		finish() {
			dl.done = true
			wake.splice(0).forEach((w) => w())
		},
		fail(err: Error) {
			dl.failed = err
			dl.done = true
			wake.splice(0).forEach((w) => w())
		}
	}
}

const collect = async (gen: AsyncGenerator<Buffer>) => {
	const out: Buffer[] = []
	for await (const c of gen) out.push(c)
	return Buffer.concat(out)
}

test('legge i byte gia arrivati senza aspettare', async () => {
	const f = fake(join(dir, 'a.bin'))
	f.push(Buffer.from('ciao mondo'))
	f.finish()
	assert.equal((await collect(read(f.dl, 0, 9))).toString(), 'ciao mondo')
})

test('aspetta i byte che non sono ancora arrivati', async () => {
	const f = fake(join(dir, 'b.bin'))
	f.push(Buffer.from('prima'))
	const pending = collect(read(f.dl, 0, 9))
	// la lettura non puo' essere finita: mancano cinque byte
	let finito = false
	pending.then(() => (finito = true))
	await new Promise((r) => setImmediate(r))
	assert.equal(finito, false)
	f.push(Buffer.from('dopo!'))
	f.finish()
	assert.equal((await pending).toString(), 'primadopo!')
})

test('un seek serve solo l intervallo chiesto', async () => {
	const f = fake(join(dir, 'c.bin'))
	f.push(Buffer.from('0123456789'))
	f.finish()
	assert.equal((await collect(read(f.dl, 3, 6))).toString(), '3456')
})

test('un seek oltre i byte arrivati aspetta e poi serve', async () => {
	const f = fake(join(dir, 'd.bin'))
	f.push(Buffer.from('0123'))
	const pending = collect(read(f.dl, 6, 9))
	await new Promise((r) => setImmediate(r))
	f.push(Buffer.from('456789'))
	f.finish()
	assert.equal((await pending).toString(), '6789')
})

test('se il download finisce prima del previsto la lettura termina', async () => {
	const f = fake(join(dir, 'e.bin'))
	f.push(Buffer.from('corto'))
	f.finish()
	assert.equal((await collect(read(f.dl, 0, 999))).toString(), 'corto')
})

test('un errore del download arriva a chi legge', async () => {
	const f = fake(join(dir, 'f.bin'))
	const pending = collect(read(f.dl, 0, 9))
	f.fail(new Error('Deezer ha chiuso'))
	await assert.rejects(pending, /Deezer ha chiuso/)
})

test('a download is too slow when it brings less than the song needs, after the grace', async () => {
	const { initDb } = await import('./db.ts')
	const { tooSlow, effectiveQuality } = await import('./download.ts')
	initDb(mkdtempSync(join(tmpdir(), 'ruscello-slow-')))
	// a 24 MB song of 200 s needs 120 kB/s; with the 1.5 ratio below 180 kB/s is slow
	assert.equal(tooSlow(1_000_000, 10, 24_000_000, 200), true, '100 kB/s')
	assert.equal(tooSlow(5_000_000, 10, 24_000_000, 200), false, '500 kB/s')
	assert.equal(tooSlow(10_000, 3, 24_000_000, 200), false, 'too early to say')
	assert.equal(effectiveQuality('flac'), 'flac', 'not slow: FLAC stays FLAC')
})
