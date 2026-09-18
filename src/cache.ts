import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting } from './db.ts'
import { SUFFIX, type Quality } from './quality.ts'

/** Cache audio su disco, non una libreria: nessun brano viene importato o
 *  indicizzato, i file sono usa e getta e nessuno li ritrova per nome.
 *  Esiste per due motivi tecnici:
 *   - il seek: lucida restituisce solo uno stream dal byte 0, senza un file
 *     locale una richiesta con Range non e' servibile;
 *   - non bruciare una richiesta all'account Deezer a ogni replay.
 *  Il limite vero e' lo spazio (`cacheMaxMb`): sopra il tetto si butta la
 *  traccia usata meno di recente. `cacheTtlMinutes` aggiunge una scadenza a
 *  tempo per chi non vuole tracce ferme sul disco (0 = nessuna scadenza). */

let dir = ''

export function initCache(dataDir: string) {
	dir = join(dataDir, 'cache')
	mkdirSync(dir, { recursive: true })
	sweep() // avanzi di un'uscita sporca
}

export const mimeFor = (ext: string) => (ext === 'flac' ? 'audio/flac' : 'audio/mpeg')
const EXT: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/flac': 'flac', 'audio/x-flac': 'flac' }
export const extFor = (mimeType: string) => EXT[mimeType] ?? 'mp3'

/** La stessa traccia puo' stare in cache in piu' qualita': la chiave le
 *  distingue, altrimenti chi chiede MP3 si ritroverebbe servito il FLAC che
 *  qualcun altro ha scaricato prima.
 *  ponytail: con un account free Deezer serve 128 comunque, quindi le tre
 *  chiavi possono contenere lo stesso audio. Spreco piccolo, nessun danno. */
export const token = (deezerId: string, quality: Quality) => `${deezerId}-${quality}`

const ttlMs = () => Number(getSetting('cacheTtlMinutes') || 0) * 60_000

export type Cached = { path: string; size: number; ext: string }

/** `touch` solo quando il file viene davvero riprodotto: le richieste di
 *  metadati non devono tenere in vita una traccia che nessuno ascolta. */
export function find(deezerId: string, quality: Quality, touch = false): Cached | undefined {
	if (!dir) return undefined
	// L'estensione registrata e' quella davvero consegnata: un account senza
	// lossless risponde MP3 anche a chi chiede FLAC, e il file non va etichettato
	// male o il client riceverebbe un Content-Type che non corrisponde.
	for (const ext of [SUFFIX[quality], SUFFIX[quality] === 'flac' ? 'mp3' : 'flac']) {
		const path = join(dir, `${token(deezerId, quality)}.${ext}`)
		if (!existsSync(path)) continue
		if (touch) {
			const now = new Date()
			try {
				utimesSync(path, now, now)
			} catch {}
		}
		return { path, size: statSync(path).size, ext }
	}
	return undefined
}

/* ---------- riproduzioni in corso ----------
 * Un file in uso non si cancella mai, nemmeno se e' scaduto. */

const active = new Map<string, number>()
let sequence = 0

export function acquire(key: string) {
	active.set(key, (active.get(key) ?? 0) + 1)
}

export function release(key: string) {
	const left = (active.get(key) ?? 1) - 1
	if (left > 0) active.set(key, left)
	else active.delete(key)
}

/** Scrive lo stream nella cache. Il file compare col nome definitivo solo a
 *  download completato, cosi' un'interruzione non lascia mezza traccia. */
export function writeThrough(
	deezerId: string,
	quality: Quality,
	ext: string,
	source: NodeJS.ReadableStream
): Promise<Cached> {
	const finalPath = join(dir, `${token(deezerId, quality)}.${ext}`)
	// Il temporaneo e' unico per scrittura: due riproduzioni simultanee della
	// stessa traccia scrivevano sullo stesso file e si corrompevano a vicenda.
	const tmpPath = join(dir, `.${token(deezerId, quality)}.${process.pid}.${sequence++}.part`)
	const file = createWriteStream(tmpPath)
	const scrap = () => rmSync(tmpPath, { force: true })
	source.pipe(file)
	return new Promise((resolve, reject) => {
		file.on('finish', () => {
			try {
				renameSync(tmpPath, finalPath)
				resolve({ path: finalPath, size: statSync(finalPath).size, ext })
				sweep()
			} catch (err) {
				reject(err)
			}
		})
		file.on('error', (err) => {
			scrap()
			reject(err)
		})
		source.on('error', (err) => {
			file.destroy()
			scrap()
			reject(err)
		})
	})
}

export function stats() {
	const files = entries()
	return { files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) }
}

function entries() {
	if (!dir) return []
	return readdirSync(dir)
		.filter((f) => f.endsWith('.mp3') || f.endsWith('.flac'))
		.map((f) => {
			const st = statSync(join(dir, f))
			return { id: f.replace(/\.(mp3|flac)$/, ''), path: join(dir, f), size: st.size, mtime: st.mtimeMs }
		})
}

/** Prima la scadenza a tempo (se attiva), poi il tetto di spazio. Una traccia
 *  in ascolto non si tocca mai: e' il file da cui il client sta leggendo. */
export function sweep() {
	const ttl = ttlMs()
	const maxBytes = Number(getSetting('cacheMaxMb') || 2048) * 1024 * 1024
	const now = Date.now()
	let files = entries().sort((a, b) => a.mtime - b.mtime)

	if (ttl > 0)
		files = files.filter((f) => {
			if (active.has(f.id) || now - f.mtime < ttl) return true
			rmSync(f.path, { force: true })
			return false
		})

	let total = files.reduce((n, f) => n + f.size, 0)
	for (const f of files) {
		if (total <= maxBytes) break
		if (active.has(f.id)) continue
		rmSync(f.path, { force: true })
		total -= f.size
	}
}

export function startSweeper(intervalMs = 60_000) {
	const timer = setInterval(sweep, intervalMs)
	timer.unref()
	return timer
}

export function clear() {
	for (const f of entries()) if (!active.has(f.id)) rmSync(f.path, { force: true })
}
