import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'node:fs'
import { fetchStream } from './deezer.ts'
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

/** Avvia il download, o restituisce quello gia' in corso per la stessa
 *  traccia e qualita'. */
export function begin(deezerId: string, quality: Quality): Promise<Download> {
	const key = cache.token(deezerId, quality)
	const running = inFlight.get(key)
	if (running) return running

	const job = (async () => {
		const source = await fetchStream(deezerId, quality)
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
		source.stream.on('data', (chunk: Buffer) => {
			dl.written += chunk.length
			ring()
		})
		source.stream.pipe(file)

		file.on('finish', () => {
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
		})

		const fail = (err: Error) => {
			dl.failed = err
			dl.done = true
			file.destroy()
			rmSync(tmp, { force: true })
			ring()
			inFlight.delete(key)
		}
		source.stream.on('error', fail)
		file.on('error', fail)

		return dl
	})()

	inFlight.set(key, job)
	job.catch(() => inFlight.delete(key))
	return job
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
