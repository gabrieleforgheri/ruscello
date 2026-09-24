import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/* Le copertine delle playlist scelte dalle foto del telefono (yG Music,
 * PlaylistEdit). Subsonic non ha un modo per caricarle: arrivano da
 * POST /app/api/playlist/:id/copertina (app.ts), gia' ritagliate e ridotte
 * a 600x600 dal telefono. Stanno in DATA_DIR/covers/<id>.jpg; una playlist
 * che ne ha una espone coverArt "pl-<id>", che getCoverArt serve da qui. */

let dir = ''
const present = new Set<string>()

export function initCovers(dataDir: string) {
	dir = join(dataDir, 'covers')
	mkdirSync(dir, { recursive: true })
	for (const f of readdirSync(dir)) if (f.endsWith('.jpg')) present.add(f.slice(0, -4))
}

export const coverFile = (playlistId: string | number) => join(dir, `${playlistId}.jpg`)
export const hasCover = (playlistId: string | number) => present.has(String(playlistId))

export const MAX_COVER = 2 * 1024 * 1024

/** Solo JPEG o PNG veri (dai primi byte, non dal tipo dichiarato) e non troppo grandi. */
export function isImage(buf: Buffer): boolean {
	const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
	const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
	return (jpeg || png) && buf.length <= MAX_COVER
}

export function saveCover(playlistId: number, buf: Buffer) {
	writeFileSync(coverFile(playlistId), buf)
	present.add(String(playlistId))
}

export function dropCover(playlistId: number) {
	if (!present.delete(String(playlistId))) return
	rmSync(coverFile(playlistId), { force: true })
}

export const coverExists = (playlistId: string) => hasCover(playlistId) && existsSync(coverFile(playlistId))
