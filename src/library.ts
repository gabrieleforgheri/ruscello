import { getDb, getUserPref, param } from './db.ts'
import { cached, type CAlbum, type CArtist, type CTrack } from './catalog.ts'

/** "Libreria" qui non sono file su disco: e' quello che l'utente ha toccato.
 *  Preferiti, brani in playlist e ascolti fanno comparire album e artisti nelle
 *  schermate di navigazione, come la libreria di un servizio di streaming. */

const TOUCHED = `
	SELECT entity_id FROM stars WHERE user_id = :uid
	UNION SELECT entity_id FROM plays WHERE user_id = :uid
	UNION SELECT pt.entity_id FROM playlist_tracks pt
	  JOIN playlists p ON p.id = pt.playlist_id WHERE p.user_id = :uid`

/* The "+" before `kind` keeps SQLite off the entities_kind index: with it, it walked every track of
 * the catalogue (139,000 on 15/12/2026, 0.3-0.6 s) instead of the user's few thousand by id. The
 * database is synchronous, so the whole server stood still meanwhile, music included. */
export function libraryAlbumIds(userId: number): string[] {
	const rows = getDb()
		.prepare(
			`SELECT DISTINCT json_extract(json, '$.albumId') AS id FROM entities
			 WHERE +kind = 'track' AND id IN (${TOUCHED}) AND id IS NOT NULL
			 UNION
			 SELECT entity_id FROM stars WHERE user_id = :uid AND entity_id LIKE 'al-%'`
		)
		.all({ uid: userId }) as { id: string | null }[]
	return rows.map((r) => r.id).filter((id): id is string => !!id)
}

export function libraryArtistIds(userId: number): string[] {
	const rows = getDb()
		.prepare(
			`SELECT DISTINCT json_extract(json, '$.artistId') AS id FROM entities
			 WHERE +kind = 'track' AND id IN (${TOUCHED}) AND id IS NOT NULL
			 UNION
			 SELECT entity_id FROM stars WHERE user_id = :uid AND entity_id LIKE 'ar-%'`
		)
		.all({ uid: userId }) as { id: string | null }[]
	return rows.map((r) => r.id).filter((id): id is string => !!id)
}

export function libraryTrackIds(userId: number): string[] {
	const rows = getDb().prepare(`SELECT DISTINCT entity_id AS id FROM (${TOUCHED})`).all({ uid: userId }) as {
		id: string
	}[]
	return rows.map((r) => r.id).filter((id) => id.startsWith('tr-'))
}

export function load<T extends CAlbum | CArtist | CTrack>(ids: string[]): T[] {
	return ids.map((id) => cached<T>(id, true)).filter((e): e is T => !!e)
}

/* ---------- preferiti ---------- */

export function starredIds(userId: number): Map<string, number> {
	const rows = getDb()
		.prepare('SELECT entity_id, created_at FROM stars WHERE user_id = ?')
		.all(userId) as { entity_id: string; created_at: number }[]
	return new Map(rows.map((r) => [r.entity_id, r.created_at]))
}

export function star(userId: number, entityId: string) {
	getDb()
		.prepare('INSERT INTO stars (user_id, entity_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
		.run(userId, entityId, Date.now())
}

export function unstar(userId: number, entityId: string) {
	getDb().prepare('DELETE FROM stars WHERE user_id = ? AND entity_id = ?').run(userId, entityId)
}

/* ---------- nascosti dai consigli ---------- */

/** False when the user already has `hiddenMax` rows (security review 07/10/2026). Snoozing again
 *  starts the days over; expired snoozes go first. */
export function hide(userId: number, contextId: string, entityId: string, now = Date.now()): boolean {
	const db = getDb()
	db.prepare("DELETE FROM hidden WHERE user_id = ? AND context_id = 'rimanda' AND created_at < ?").run(userId, now - param('snoozeDays') * 86_400_000)
	const { n } = db.prepare('SELECT COUNT(*) AS n FROM hidden WHERE user_id = ?').get(userId) as { n: number }
	if (n >= param('hiddenMax')) return false
	db.prepare(
		`INSERT INTO hidden (user_id, context_id, entity_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO ${contextId === 'rimanda' ? 'UPDATE SET created_at = excluded.created_at' : 'NOTHING'}`
	).run(userId, contextId, entityId, now)
	return true
}

export function unhide(userId: number, contextId: string, entityId: string) {
	getDb().prepare('DELETE FROM hidden WHERE user_id = ? AND context_id = ? AND entity_id = ?').run(userId, contextId, entityId)
}

export function hiddenIn(userId: number, contextId: string): Set<string> {
	const rows = getDb().prepare('SELECT entity_id FROM hidden WHERE user_id = ? AND context_id = ?').all(userId, contextId) as { entity_id: string }[]
	return new Set(rows.map((r) => r.entity_id))
}

export function hiddenAll(userId: number) {
	return getDb()
		.prepare('SELECT context_id AS context, entity_id AS id, created_at AS at FROM hidden WHERE user_id = ? ORDER BY created_at DESC')
		.all(userId) as { context: string; id: string; at: number }[]
}

/* ---------- voti ---------- */

export function setRating(userId: number, entityId: string, rating: number) {
	if (rating <= 0) {
		getDb().prepare('DELETE FROM ratings WHERE user_id = ? AND entity_id = ?').run(userId, entityId)
		return
	}
	getDb()
		.prepare(
			`INSERT INTO ratings (user_id, entity_id, rating, created_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(user_id, entity_id) DO UPDATE SET rating = excluded.rating, created_at = excluded.created_at`
		)
		.run(userId, entityId, Math.min(5, Math.round(rating)), Date.now())
}

export function ratings(userId: number): Map<string, number> {
	const rows = getDb()
		.prepare('SELECT entity_id, rating FROM ratings WHERE user_id = ?')
		.all(userId) as { entity_id: string; rating: number }[]
	return new Map(rows.map((r) => [r.entity_id, r.rating]))
}

/* ---------- ascolti ---------- */

export function recordPlay(userId: number, entityId: string) {
	getDb()
		.prepare(
			`INSERT INTO plays (user_id, entity_id, play_count, last_played) VALUES (?, ?, 1, ?)
			 ON CONFLICT(user_id, entity_id) DO UPDATE SET play_count = play_count + 1, last_played = excluded.last_played`
		)
		.run(userId, entityId, Date.now())
}

/** Gli ascolti sommati per album o per artista: `plays` li tiene per brano, e
 *  "recenti" e "piu' ascoltati" per album leggevano chiavi che non c'erano (tutti
 *  a zero, ordine a caso). */
/** `taste`: without the songs excluded from the taste profile (recommendations, not history). */
export function playStatsBy(userId: number, field: 'albumId' | 'artistId', taste = false): Map<string, { count: number; last: number }> {
	const rows = getDb()
		.prepare(
			// "gid", non "id": in WHERE e GROUP BY vincerebbe la colonna e.id (il brano)
			`SELECT json_extract(e.json, '$.${field}') AS gid, SUM(p.play_count) AS count, MAX(p.last_played) AS last
			 FROM plays p JOIN entities e ON e.id = p.entity_id AND +e.kind = 'track'
			 WHERE p.user_id = ? AND gid IS NOT NULL AND gid != ''${taste ? ` AND p.entity_id NOT IN (${EXCLUDED_SQL})` : ''} GROUP BY gid`
		)
		.all(...(taste ? [userId, userId, userId] : [userId])) as { gid: string; count: number; last: number }[]
	return new Map(rows.map((r) => [r.gid, { count: r.count, last: r.last }]))
}

export function playStats(userId: number): Map<string, { count: number; last: number }> {
	const rows = getDb()
		.prepare('SELECT entity_id, play_count, last_played FROM plays WHERE user_id = ?')
		.all(userId) as { entity_id: string; play_count: number; last_played: number }[]
	return new Map(rows.map((r) => [r.entity_id, { count: r.play_count, last: r.last_played }]))
}

/** Explicit songs allowed for this account (default yes): off, the server does not stream them
 *  to any client and yG Music greys them out and skips them, like Spotify (owner, 07/10/2026). */
export const explicitAllowed = (userId: number) => getUserPref(userId, 'esplicito') !== 'off'

/* Hiding songs like Spotify (owner, 07/10/2026), in the same `hidden` table by context:
 *   salta:<list>     "Hide song" in an album or playlist: greyed and skipped there (the app);
 *   rimanda          "Snooze": out of every recommendation for `snoozeDays`;
 *   gusto            a song excluded from the taste profile;
 *   gusto-playlist   an own playlist excluded: its songs' plays do not shape recommendations. */
export const SNOOZE = 'rimanda'
export const TASTE = 'gusto'
export const TASTE_PLAYLIST = 'gusto-playlist'

/** Songs snoozed in the last `snoozeDays` days. */
export function snoozed(userId: number, now = Date.now()): Set<string> {
	const rows = getDb()
		.prepare('SELECT entity_id FROM hidden WHERE user_id = ? AND context_id = ? AND created_at >= ?')
		.all(userId, SNOOZE, now - param('snoozeDays') * 86_400_000) as { entity_id: string }[]
	return new Set(rows.map((r) => r.entity_id))
}

/** SQL for the songs excluded from the taste profile (two `?` = the user id twice). */
const EXCLUDED_SQL = `SELECT entity_id FROM hidden WHERE user_id = ? AND context_id = '${TASTE}'
	UNION SELECT pt.entity_id FROM hidden h JOIN playlist_tracks pt ON pt.playlist_id = CAST(h.entity_id AS INTEGER)
	WHERE h.user_id = ? AND h.context_id = '${TASTE_PLAYLIST}'`

export function tasteExcluded(userId: number): Set<string> {
	const rows = getDb().prepare(EXCLUDED_SQL).all(userId, userId) as { entity_id: string }[]
	return new Set(rows.map((r) => r.entity_id))
}
