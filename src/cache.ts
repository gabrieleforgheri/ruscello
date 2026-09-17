import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting } from './db.ts'

/** Cache audio su disco. Serve a due cose: dare il seek ai client (lucida
 *  restituisce solo uno stream dal byte 0, senza Range) e non riscaricare la
 *  stessa traccia a ogni play. Tenuta sotto controllo con una LRU sul mtime. */

let dir = ''

export function initCache(dataDir: string) {
	dir = join(dataDir, 'cache')
	mkdirSync(dir, { recursive: true })
}

const EXT: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/flac': 'flac', 'audio/x-flac': 'flac' }
export const extFor = (mimeType: string) => EXT[mimeType] ?? 'mp3'
export const mimeFor = (ext: string) => (ext === 'flac' ? 'audio/flac' : 'audio/mpeg')

export type Cached = { path: string; size: number; ext: string }

export function find(deezerId: string): Cached | undefined {
	for (const ext of ['flac', 'mp3']) {
		const path = join(dir, `${deezerId}.${ext}`)
		if (!existsSync(path)) continue
		const now = new Date()
		try {
			utimesSync(path, now, now) // tocca il file: e' l'orologio della LRU
		} catch {}
		return { path, size: statSync(path).size, ext }
	}
	return undefined
}

/** Scrive lo stream nella cache. Il file compare con il nome definitivo solo a
 *  download completato, cosi' un'interruzione non lascia mezza traccia in cache. */
export function writeThrough(deezerId: string, ext: string, source: NodeJS.ReadableStream): Promise<Cached> {
	const finalPath = join(dir, `${deezerId}.${ext}`)
	const tmpPath = join(dir, `.${deezerId}.${process.pid}.part`)
	const file = createWriteStream(tmpPath)
	const scrap = () => rmSync(tmpPath, { force: true })
	source.pipe(file)
	return new Promise((resolve, reject) => {
		file.on('finish', () => {
			try {
				renameSync(tmpPath, finalPath)
				resolve({ path: finalPath, size: statSync(finalPath).size, ext })
				evict()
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
			return { path: join(dir, f), size: st.size, mtime: st.mtimeMs }
		})
}

export function evict() {
	const maxBytes = Number(getSetting('cacheMaxMb') || 2048) * 1024 * 1024
	const files = entries().sort((a, b) => a.mtime - b.mtime)
	let total = files.reduce((n, f) => n + f.size, 0)
	while (total > maxBytes && files.length) {
		const victim = files.shift()!
		rmSync(victim.path, { force: true })
		total -= victim.size
	}
}

export function clear() {
	for (const f of entries()) rmSync(f.path, { force: true })
}
