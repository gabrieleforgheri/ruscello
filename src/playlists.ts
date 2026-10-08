import { getDb, getSetting, setSetting, transaction, type Playlist, type User } from './db.ts'
import { dropCover, hasCover } from './covers.ts'
import { cached, type CAlbum, type CTrack } from './catalog.ts'
import { sign, verify } from './secrets.ts'
import type { Ctx } from './subsonic/entities.ts'

/** Le playlist sono locali (non esistono su Deezer) e contengono id di tracce
 *  Deezer. Gli id playlist restano numerici: alcuni client li trattano da int. */

export function listFor(user: User): Playlist[] {
	return getDb()
		.prepare('SELECT * FROM playlists WHERE user_id = ? OR public = 1 ORDER BY name')
		.all(user.id) as Playlist[]
}

function row(id: string): Playlist | undefined {
	return getDb().prepare('SELECT * FROM playlists WHERE id = ?').get(Number(id)) as Playlist | undefined
}

/* Share links, like Spotify (owner's choice, 07/10/2026): anyone logged in who has
 * the link of a private playlist can open it, read-only, without it entering their
 * lists. Ids are sequential, so the link carries a key (`chiave`) only the server
 * can make; the owner gets it from `shareKey`. */
export const shareKey = (p: Playlist) => sign('playlist', String(p.id))

function readable(p: Playlist | undefined, user: User, key?: string) {
	if (!p) return undefined
	if (p.user_id === user.id || p.public === 1 || user.is_admin === 1) return p
	return key && verify('playlist', String(p.id), key) ? p : undefined
}

/** Whether `user` may see the playlist (and its custom cover), with the share `key` if any. */
export const canRead = (id: string, user: User, key?: string) => !!readable(row(id), user, key)

export function writable(id: string, user: User): Playlist {
	const p = row(id)
	if (!p) throw new Error('Playlist non trovata')
	if (p.user_id !== user.id && user.is_admin !== 1) throw new Error('Playlist di un altro utente')
	return p
}

export function trackIds(playlistId: number): string[] {
	return (
		getDb().prepare('SELECT entity_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY pos').all(playlistId) as {
			entity_id: string
		}[]
	).map((r) => r.entity_id)
}

export function get(id: string, user: User, key?: string): { playlist: Playlist; tracks: CTrack[] } | undefined {
	const playlist = readable(row(id), user, key)
	if (!playlist) return undefined
	const tracks = trackIds(playlist.id)
		.map((tid) => cached<CTrack>(tid, true))
		.filter((t): t is CTrack => !!t)
	return { playlist, tracks }
}

function writeTracks(playlistId: number, ids: string[]) {
	const db = getDb()
	db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(playlistId)
	const insert = db.prepare('INSERT INTO playlist_tracks (playlist_id, pos, entity_id) VALUES (?, ?, ?)')
	ids.forEach((entityId, pos) => insert.run(playlistId, pos, entityId))
	db.prepare('UPDATE playlists SET changed_at = ? WHERE id = ?').run(Date.now(), playlistId)
}

/* Ogni scrittura va in una transazione (vedi `transaction`): writeTracks
 * cancella e reinserisce, e senza transazione un errore a meta' lascia la
 * playlist troncata. Le funzioni qui sotto sono gli unici punti d'ingresso;
 * writeTracks non apre una transazione sua perche' verrebbe annidata. */

export function create(user: User, name: string, songIds: string[]): string {
	return transaction(() => {
		const now = Date.now()
		const info = getDb()
			.prepare('INSERT INTO playlists (user_id, name, public, created_at, changed_at) VALUES (?, ?, 0, ?, ?)')
			.run(user.id, name, now, now)
		const id = Number(info.lastInsertRowid)
		writeTracks(id, songIds)
		return String(id)
	})
}

export function replace(id: string, user: User, name: string | undefined, songIds: string[]) {
	transaction(() => {
		const playlist = writable(id, user)
		if (name) getDb().prepare('UPDATE playlists SET name = ? WHERE id = ?').run(name, playlist.id)
		writeTracks(playlist.id, songIds)
	})
}

export function update(
	id: string,
	user: User,
	patch: {
		name?: string
		comment?: string
		public?: boolean
		add?: string[]
		removeIndexes?: number[]
	}
) {
	transaction(() => applyUpdate(id, user, patch))
}

function applyUpdate(id: string, user: User, patch: Parameters<typeof update>[2]) {
	const playlist = writable(id, user)
	const db = getDb()
	if (patch.name !== undefined) db.prepare('UPDATE playlists SET name = ? WHERE id = ?').run(patch.name, playlist.id)
	if (patch.comment !== undefined)
		db.prepare('UPDATE playlists SET comment = ? WHERE id = ?').run(patch.comment, playlist.id)
	if (patch.public !== undefined)
		db.prepare('UPDATE playlists SET public = ? WHERE id = ?').run(patch.public ? 1 : 0, playlist.id)

	const remove = new Set(patch.removeIndexes ?? [])
	if (remove.size || patch.add?.length) {
		const next = trackIds(playlist.id).filter((_, i) => !remove.has(i))
		writeTracks(playlist.id, [...next, ...(patch.add ?? [])])
	}
}

export function remove(id: string, user: User) {
	transaction(() => {
		const playlist = writable(id, user)
		getDb().prepare('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(playlist.id)
		getDb().prepare('DELETE FROM playlists WHERE id = ?').run(playlist.id)
		dropCover(playlist.id)
	})
}

/** `key`: the share key the viewer opened it with; it rides in the cover id so the cover
 *  check (`getCoverArt`) lets them see it too. */
export function toSubsonic(p: Playlist, ctx: Ctx, key?: string) {
	const tracks = trackIds(p.id)
		.map((id) => cached<CTrack>(id, true))
		.filter((t): t is CTrack => !!t)
	return {
		id: String(p.id),
		name: p.name,
		comment: p.comment ?? undefined,
		owner: ownerName(p.user_id),
		public: p.public === 1,
		songCount: tracks.length,
		duration: tracks.reduce((n, t) => n + t.duration, 0),
		created: new Date(p.created_at).toISOString(),
		changed: new Date(p.changed_at).toISOString(),
		coverArt: hasCover(p.id) ? `pl-${p.id}${key && p.user_id !== ctx.userId && p.public !== 1 ? `.${key}` : ''}` : tracks[0]?.albumId,
		// only the owner gets the share link key (shareKey)
		...(p.user_id === ctx.userId ? { chiave: shareKey(p) } : {}),
		starred: ctx.starred.has(`pl-${p.id}`) ? new Date(ctx.starred.get(`pl-${p.id}`)!).toISOString() : undefined
	}
}

/** Una playlist Deezer messa tra i preferiti compare nella sezione Playlist
 *  accanto a quelle locali: e' li' che uno va a ricercarsela. Resta in sola
 *  lettura, il contenuto lo decide Deezer e si aggiorna da solo. */
export function dzToSubsonic(a: CAlbum, ctx: Ctx) {
	const at = new Date(ctx.starred.get(a.id) ?? Date.now()).toISOString()
	return {
		id: a.id,
		name: a.name,
		comment: `Playlist Deezer di ${a.artist}`,
		owner: a.artist,
		public: false,
		songCount: a.trackCount ?? 0,
		duration: a.duration ?? 0,
		created: at,
		changed: at,
		coverArt: a.id,
		starred: at
	}
}

function ownerName(userId: number): string {
	const row = getDb().prepare('SELECT username FROM users WHERE id = ?').get(userId) as
		| { username: string }
		| undefined
	return row?.username ?? 'sconosciuto'
}

/* ---------- coda di riproduzione (savePlayQueue/getPlayQueue) ---------- */

export type PlayQueue = {
	current?: string
	position: number
	ids: string[]
	changedBy: string
	changed: number
}

export function savePlayQueue(userId: number, queue: Omit<PlayQueue, 'changed'>) {
	setSetting(`playqueue:${userId}`, JSON.stringify({ ...queue, changed: Date.now() }))
}

export function loadPlayQueue(userId: number): PlayQueue | undefined {
	const raw = getSetting(`playqueue:${userId}`)
	return raw ? (JSON.parse(raw) as PlayQueue) : undefined
}
