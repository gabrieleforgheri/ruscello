import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'node:fs'
import type { Readable } from 'node:stream'
import * as catalog from './catalog.ts'
import { getDb, param } from './db.ts'
import { fetchStream, type DeezerStream } from './deezer.ts'
import { exitVia } from './uscita.ts'
import * as cache from './cache.ts'
import type { Quality } from './quality.ts'

/** Un download in corso servibile mentre arriva.
 *
 *  Senza questo, una traccia fredda si poteva solo mandare in blocco (risposta
 *  chunked, niente seek) oppure aspettare il file intero — 43 secondi per un
 *  FLAC. Qui il download parte una volta sola e chi legge prende i byte che ci
 *  sono, aspettando solo quelli che gli servono davvero: la riproduzione parte
 *  subito e il seek funziona su un file ancora incompleto. */
export type Download = {
	key: string
	/** Quella consegnata, che puo' essere sotto quella chiesta (account free):
	 *  il file va in cache sotto questa, o un 128 resterebbe li' come 320
	 *  anche dopo il ritorno di un premium. */
	quality: Quality
	ext: string
	/** Dimensione totale dichiarata da Deezer. Se manca si puo' solo mandare
	 *  tutto in chunked, senza Range. */
	size?: number
	written: number
	done: boolean
	failed?: Error
	/** Passa dal temporaneo al definitivo quando il download finisce. */
	path: string
	wait(): Promise<void>
}

const inFlight = new Map<string, Promise<Download>>()

export function current(key: string): Promise<Download> | undefined {
	return inFlight.get(key)
}

/** Downloads slower than the song lasts, owner 12/12/2026: some came at a third of the speed the
 *  song plays at, while others in the same minutes took seconds. One is started again (another
 *  account first, when one has the same quality; else a new connection, often another Deezer
 *  server) from the byte it had reached; after `downloadSlowRetries` tries FLAC gives way to
 *  MP3 320 for `downloadSlowFallbackMinutes`. Every download goes in `download_log`. */
let slowUntil = 0

/** The quality to download: FLAC asked while Deezer is slow becomes MP3 320. */
export const effectiveQuality = (quality: Quality, now = Date.now()): Quality => (quality === 'flac' && now < slowUntil ? 'mp3_320' : quality)

/** Too slow: fewer bytes a second than the song needs to play, times `downloadSlowRatio`. */
export function tooSlow(bytes: number, seconds: number, size: number, duration: number): boolean {
	return seconds >= param('downloadSlowGraceSeconds') && bytes / seconds < (size / duration) * param('downloadSlowRatio')
}

/** Avvia il download, o restituisce quello gia' in corso per la stessa
 *  traccia e qualita'. */
export function begin(deezerId: string, asked: Quality): Promise<Download> {
	const quality = effectiveQuality(asked)
	const key = cache.token(deezerId, quality)
	const running = inFlight.get(key)
	if (running) return running

	const t0 = Date.now()
	const job = (async () => {
		let source = await fetchStream(deezerId, quality)
		const ext = cache.extFor(source.mimeType)
		const { tmp, final } = cache.paths(deezerId, source.quality, ext)

		let wake: (() => void)[] = []
		const ring = () => {
			const waiting = wake
			wake = []
			for (const w of waiting) w()
		}

		const dl: Download = {
			key: cache.token(deezerId, source.quality),
			quality: source.quality,
			ext,
			size: source.sizeBytes,
			written: 0,
			done: false,
			path: tmp,
			wait: () => new Promise<void>((resolve) => wake.push(resolve))
		}

		const file = createWriteStream(tmp)
		let restarts = 0
		const duration = catalog.cached<catalog.CTrack>(`tr-${deezerId}`, true)?.duration
		const log = (ok: boolean, error?: string) => {
			const ms = Date.now() - t0
			logDownload({ at: t0, track: deezerId, quality: dl.quality, account: source.accountId, via: exitVia(), bytes: dl.written, ms, restarts, ok, duration, error })
			console.log(`[download] ${deezerId} ${dl.quality} ${(dl.written / 1e6).toFixed(1)} MB in ${(ms / 1000).toFixed(1)} s (${((dl.written * 8) / Math.max(ms, 1) / 1000).toFixed(1)} Mbit/s), account ${source.accountId}, ${exitVia()}${restarts ? `, ${restarts} restarts` : ''}${ok ? '' : ', failed'}`)
		}

		const fail = (err: Error) => {
			if (dl.done) return
			clearInterval(watch)
			dl.failed = err
			dl.done = true
			file.destroy()
			rmSync(tmp, { force: true })
			ring()
			inFlight.delete(key)
			log(false, err.message)
		}

		/** Bytes of `s` into the file, past the first `skip` (already written by the one before). */
		const attach = (s: DeezerStream, skip: number) => {
			s.stream.on('data', (chunk: Buffer) => {
				if (source !== s) return
				let c = chunk
				if (skip > 0) {
					if (c.length <= skip) return void (skip -= c.length)
					c = c.subarray(skip)
					skip = 0
				}
				dl.written += c.length
				if (!file.write(c)) {
					s.stream.pause()
					file.once('drain', () => s.stream.resume())
				}
				ring()
			})
			s.stream.on('end', () => source === s && file.end())
			s.stream.on('error', (err: Error) => source === s && fail(err))
		}
		attach(source, 0)

		// the watchdog: the bytes since the last (re)start against what the song needs
		let since = { at: Date.now(), bytes: 0 }
		let busy = false
		const watch = setInterval(async () => {
			if (dl.done || busy || !dl.size || !duration) return
			if (!tooSlow(dl.written - since.bytes, (Date.now() - since.at) / 1000, dl.size, duration)) return
			if (restarts >= param('downloadSlowRetries')) {
				clearInterval(watch)
				if (quality === 'flac') {
					slowUntil = Date.now() + param('downloadSlowFallbackMinutes') * 60_000
					console.log(`[download] ${deezerId} still slow after ${restarts} restarts: MP3 320 instead of FLAC for ${param('downloadSlowFallbackMinutes')} min`)
				}
				return
			}
			busy = true
			restarts++
			try {
				const next = await fetchStream(deezerId, quality, source.accountId)
				// the same file or nothing: another quality or size cannot go on from the same byte
				if (dl.done || next.quality !== dl.quality || (next.sizeBytes !== undefined && next.sizeBytes !== dl.size)) {
					;(next.stream as Readable).destroy?.()
				} else {
					const old = source
					source = next
					attach(next, dl.written)
					since = { at: Date.now(), bytes: dl.written }
					;(old.stream as Readable).destroy?.()
				}
			} catch {
				// no other way now: the first one goes on
			} finally {
				busy = false
			}
		}, 2000)
		watch.unref?.()

		file.on('finish', () => {
			clearInterval(watch)
			try {
				renameSync(tmp, final)
				dl.path = final
				dl.written = statSync(final).size
				// una dimensione dichiarata sbagliata romperebbe le letture
				// successive: da qui in poi conta quella vera
				dl.size = dl.written
			} catch (err) {
				dl.failed = err as Error
			}
			dl.done = true
			ring()
			inFlight.delete(key)
			cache.sweep()
			log(!dl.failed, dl.failed?.message)
		})
		file.on('error', fail)

		return dl
	})()

	inFlight.set(key, job)
	job.catch((err: Error) => {
		inFlight.delete(key)
		// never started (song not available, no account): in the dashboard like the others
		logDownload({ at: t0, track: deezerId, quality, account: null, via: exitVia(), bytes: 0, ms: Date.now() - t0, restarts: 0, ok: false, error: err.message })
	})
	return job
}

type Logged = { at: number; track: string; quality: Quality; account: number | null; via: string; bytes: number; ms: number; restarts: number; ok: boolean; duration?: number; error?: string }
/** One row per download, kept `downloadLogDays`: which account and exit, how fast. */
function logDownload(r: Logged) {
	try {
		const db = getDb()
		db.prepare('INSERT INTO download_log (at, track, quality, account_id, via, bytes, ms, restarts, ok, duration, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.at, r.track, r.quality, r.account, r.via, r.bytes, r.ms, r.restarts, r.ok ? 1 : 0, r.duration ?? null, r.error?.slice(0, 200) ?? null)
		if (Math.random() < 0.02) db.prepare('DELETE FROM download_log WHERE at < ?').run(Date.now() - param('downloadLogDays') * 86_400_000)
	} catch {
		// a log that cannot be written never stops the music
	}
}

/** Byte da `start` a `end` compresi, aspettando quelli non ancora arrivati. */
export async function* read(dl: Download, start: number, end: number): AsyncGenerator<Buffer> {
	let pos = start
	while (pos <= end) {
		if (dl.failed) throw dl.failed
		const available = Math.min(dl.written, end + 1)
		if (pos < available) {
			// `dl.path` si rilegge a ogni giro: a download finito il file e' stato
			// rinominato, e il contenuto agli stessi offset e' lo stesso
			for await (const chunk of createReadStream(dl.path, { start: pos, end: available - 1 })) {
				yield chunk as Buffer
				pos += (chunk as Buffer).length
			}
		} else if (dl.done) {
			return // non arriveranno altri byte
		} else {
			await dl.wait()
		}
	}
}

/** What the dashboard home shows about downloads: the last 24 hours, by account and exit, the
 *  last ones, and whether MP3 320 is standing in for FLAC. A download is slow when it took longer
 *  than the song lasts. */
export function downloadReport(now = Date.now()) {
	const db = getDb()
	const since = now - 86_400_000
	const slow = 'duration IS NOT NULL AND ms > duration * 1000'
	const day = db.prepare(`SELECT count(*) AS n, coalesce(sum(${slow}), 0) AS slow, coalesce(sum(restarts > 0), 0) AS restarted, coalesce(sum(ok = 0), 0) AS failed FROM download_log WHERE at >= ?`).get(since) as { n: number; slow: number; restarted: number; failed: number }
	const group = (col: string) =>
		db.prepare(`SELECT ${col} AS key, count(*) AS n, coalesce(sum(${slow}), 0) AS slow, sum(bytes) AS bytes, sum(ms) AS ms FROM download_log WHERE at >= ? AND ok = 1 GROUP BY ${col} ORDER BY n DESC`).all(since) as { key: string | number | null; n: number; slow: number; bytes: number; ms: number }[]
	const names = new Map(db.prepare('SELECT id, name FROM accounts').all().map((a) => [(a as { id: number }).id, (a as { name: string }).name]))
	const recent = (db.prepare('SELECT at, track, quality, account_id, via, bytes, ms, restarts, ok, duration, error FROM download_log ORDER BY at DESC LIMIT 20').all() as { at: number; track: string; quality: string; account_id: number | null; via: string | null; bytes: number; ms: number; restarts: number; ok: number; duration: number | null; error: string | null }[]).map((r) => {
		const t = catalog.cached<catalog.CTrack>(`tr-${r.track}`, true)
		return { ...r, title: t?.title ?? null, artist: t?.artist ?? null, account: r.account_id === null ? null : (names.get(r.account_id) ?? null) }
	})
	return {
		day,
		accounts: group('account_id').map((g) => ({ ...g, name: g.key === null ? null : (names.get(Number(g.key)) ?? null) })),
		vias: group('via'),
		recent,
		mp3Until: slowUntil > now ? slowUntil : null
	}
}
