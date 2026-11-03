import { find as findCached, mimeFor } from '../cache.ts'
import { cached, type CAlbum, type CArtist, type CTrack } from '../catalog.ts'
import { defaultQuality } from '../deezer.ts'
import { playStats, ratings, starredIds } from '../library.ts'
import { BITRATE, SUFFIX } from '../quality.ts'
import { artistPhoto } from '../spotify.ts'

export type Ctx = {
	userId: number
	starred: Map<string, number>
	plays: Map<string, { count: number; last: number }>
	rated: Map<string, number>
}

export function makeCtx(userId: number): Ctx {
	return { userId, starred: starredIds(userId), plays: playStats(userId), rated: ratings(userId) }
}

const iso = (ms: number | undefined) => new Date(ms ?? Date.now()).toISOString()
const starredAt = (ctx: Ctx, id: string) => (ctx.starred.has(id) ? iso(ctx.starred.get(id)) : undefined)

// Stime per qualita'. Servono perche' un client Subsonic vuole dimensione e
// bitrate *prima* di riprodurre, e li usa per pianificare il buffer: una stima
// sbagliata per difetto fa smettere di scaricare a meta' brano.
function audioInfo(track: CTrack) {
	// I metadati descrivono la qualita' predefinita del server. Un client che
	// ne chiede un'altra la ottiene comunque: lo stream manda il Content-Length
	// vero, quindi il buffer lo pianifica su quello.
	const quality = defaultQuality()
	const hit = findCached(track.deezerId, quality) // senza touch: e' solo una lettura di metadati
	if (hit) {
		// il file c'e': niente stime, diciamo la verita'
		const bitRate = track.duration ? Math.round((hit.size * 8) / track.duration / 1000) : undefined
		return { size: hit.size, suffix: hit.ext, contentType: mimeFor(hit.ext), bitRate }
	}
	return {
		size: Math.round((track.duration * BITRATE[quality] * 1000) / 8),
		suffix: SUFFIX[quality],
		contentType: mimeFor(SUFFIX[quality]),
		bitRate: BITRATE[quality]
	}
}

const pad = (n: number | undefined) => String(n ?? 0).padStart(2, '0')
const safe = (s: string) => s.replace(/[\/\\:]/g, '_')

/** Tutti gli artisti del brano, ognuno col suo id (cliccabile a se' nei
 *  client OpenSubsonic), e la stessa lista come testo per chi legge solo
 *  `artist`. Senza la lista completa c'e' solo l'artista principale. */
function credits(track: CTrack) {
	const list = track.artists?.length
		? track.artists
		: track.artistId
			? [{ id: track.artistId, name: track.artist }]
			: []
	const display = list.length ? list.map((a) => a.name).join(', ') : track.artist
	return { display, list }
}

export function song(track: CTrack, ctx: Ctx) {
	const stats = ctx.plays.get(track.id)
	const audio = audioInfo(track)
	const by = credits(track)
	return {
		id: track.id,
		parent: track.albumId || undefined,
		isDir: false,
		title: track.title,
		album: track.album,
		artist: by.display,
		displayArtist: by.display,
		artists: by.list.length ? by.list : undefined,
		// l'artista dell'album e' il principale, non l'elenco completo: senza
		// questo i client lo ricavano da `artist` e mostrano "thasup, Lazza,
		// Sfera Ebbasta" come un solo link che porta a thasup
		albumArtists: track.artistId ? [{ id: track.artistId, name: track.artist }] : undefined,
		displayAlbumArtist: track.artist,
		track: track.track,
		year: track.year,
		// Deezer gives the genre only on the album: a track met elsewhere takes its album's
		genre: track.genre ?? (track.albumId ? cached<CAlbum>(track.albumId, true)?.genre : undefined),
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
		userRating: ctx.rated.get(track.id),
		explicitStatus: track.explicit ? 'explicit' : undefined,
		// OpenSubsonic; yG Music normalizes the volume with it. Deezer's `gain` is the track's
		// loudness (Metallica's Death Magnetic -5, Miles Davis' So What -19), not a gain: the
		// ReplayGain is what takes it to the -18 reference, so a quiet track is not turned down
		...(track.gain !== undefined ? { replayGain: { trackGain: Math.round((-18 - track.gain) * 100) / 100 } } : {}),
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
		// OpenSubsonic
		...(a.releaseDate ? { releaseDate: (([y, m, d]) => ({ year: y, month: m, day: d }))(a.releaseDate.split('-').map(Number)) } : {}),
		...(a.label ? { recordLabels: [{ name: a.label }] } : {}),
		...(a.recordType ? { releaseTypes: [a.recordType === 'compile' ? 'compilation' : a.recordType] } : {}),
		starred: starredAt(ctx, a.id),
		userRating: ctx.rated.get(a.id),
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
		artistImageUrl: artistPhoto(a),
		albumCount: albumCount ?? a.albumCount ?? 0,
		starred: starredAt(ctx, a.id),
		userRating: ctx.rated.get(a.id),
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
