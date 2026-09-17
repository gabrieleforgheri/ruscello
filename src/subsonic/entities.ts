import { find as findCached, mimeFor } from '../cache.ts'
import type { CAlbum, CArtist, CTrack } from '../catalog.ts'
import { playStats, starredIds } from '../library.ts'

export type Ctx = {
	starred: Map<string, number>
	plays: Map<string, { count: number; last: number }>
}

export function makeCtx(userId: number): Ctx {
	return { starred: starredIds(userId), plays: playStats(userId) }
}

const iso = (ms: number | undefined) => new Date(ms ?? Date.now()).toISOString()
const starredAt = (ctx: Ctx, id: string) => (ctx.starred.has(id) ? iso(ctx.starred.get(id)) : undefined)

/** Un client Subsonic si aspetta dimensione e bitrate anche prima di
 *  riprodurre. Se il file e' gia' in cache diciamo la verita', altrimenti
 *  stimiamo su MP3 320 (il formato piu' probabile con account premium). */
function audioInfo(track: CTrack) {
	const hit = findCached(track.deezerId) // senza touch: e' solo una lettura di metadati
	if (hit) {
		const bitRate = track.duration ? Math.round((hit.size * 8) / track.duration / 1000) : undefined
		return { size: hit.size, suffix: hit.ext, contentType: mimeFor(hit.ext), bitRate }
	}
	return {
		size: Math.round((track.duration * 320 * 1000) / 8),
		suffix: 'mp3',
		contentType: 'audio/mpeg',
		bitRate: 320
	}
}

const pad = (n: number | undefined) => String(n ?? 0).padStart(2, '0')
const safe = (s: string) => s.replace(/[\/\\:]/g, '_')

export function song(track: CTrack, ctx: Ctx) {
	const stats = ctx.plays.get(track.id)
	const audio = audioInfo(track)
	return {
		id: track.id,
		parent: track.albumId || undefined,
		isDir: false,
		title: track.title,
		album: track.album,
		artist: track.artist,
		track: track.track,
		year: track.year,
		genre: track.genre,
		coverArt: track.albumId || track.id,
		size: audio.size,
		contentType: audio.contentType,
		suffix: audio.suffix,
		duration: track.duration,
		bitRate: audio.bitRate,
		path: `${safe(track.artist)}/${safe(track.album)}/${pad(track.track)} - ${safe(track.title)}.${audio.suffix}`,
		discNumber: track.disc,
		playCount: stats?.count,
		played: stats ? iso(stats.last) : undefined,
		created: iso(undefined),
		albumId: track.albumId || undefined,
		artistId: track.artistId || undefined,
		type: 'music',
		mediaType: 'song',
		isVideo: false,
		starred: starredAt(ctx, track.id),
		explicitStatus: track.explicit ? 'explicit' : undefined,
		sortName: track.title
	}
}

export function album(a: CAlbum, ctx: Ctx, songs?: CTrack[]) {
	const stats = ctx.plays.get(a.id)
	return {
		id: a.id,
		name: a.name,
		title: a.name,
		album: a.name,
		artist: a.artist,
		artistId: a.artistId || undefined,
		coverArt: a.id,
		songCount: songs?.length ?? a.trackCount ?? 0,
		duration: songs ? songs.reduce((n, t) => n + t.duration, 0) : (a.duration ?? 0),
		created: iso(undefined),
		year: a.year,
		genre: a.genre,
		starred: starredAt(ctx, a.id),
		playCount: stats?.count,
		isDir: true,
		parent: a.artistId || undefined,
		sortName: a.name
	}
}

export function artist(a: CArtist, ctx: Ctx, albumCount?: number) {
	return {
		id: a.id,
		name: a.name,
		coverArt: a.id,
		artistImageUrl: a.cover,
		albumCount: albumCount ?? a.albumCount ?? 0,
		starred: starredAt(ctx, a.id),
		sortName: a.name
	}
}

/** getMusicDirectory: i client "a cartelle" vedono l'album come una directory. */
export function albumAsChild(a: CAlbum, ctx: Ctx) {
	return {
		id: a.id,
		parent: a.artistId || undefined,
		isDir: true,
		title: a.name,
		name: a.name,
		album: a.name,
		artist: a.artist,
		artistId: a.artistId || undefined,
		year: a.year,
		genre: a.genre,
		coverArt: a.id,
		songCount: a.trackCount,
		created: iso(undefined),
		starred: starredAt(ctx, a.id)
	}
}
