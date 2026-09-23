import { findTrack, getDzPlaylist, dzPlaylistId, type ForeignTrack } from './catalog.ts'
import { create } from './playlists.ts'
import type { User } from './db.ts'

/* Playlist importate da altre piattaforme (il portale le legge e le manda qui:
 * yG, lib/importa.js). Diventano playlist normali dell'utente, visibili in
 * ogni client.
 *
 * IN SOTTOFONDO. Senza ISRC ogni brano e' una ricerca su Deezer, che concede
 * ~50 chiamate ogni 5 secondi: una playlist di 500 brani sono minuti, piu' di
 * quanto una richiesta HTTP possa aspettare dietro al proxy. Il portale riceve
 * subito un id e poi chiede come sta andando.
 * ponytail: lo stato vive in memoria, e un riavvio a meta' perde
 * l'importazione (non la playlist, che si scrive tutta alla fine). Se
 * contasse, una tabella. */

export type Import = {
	id: string
	userId: number
	name: string
	state: 'in corso' | 'fatta' | 'errore'
	total: number
	done: number
	found: number
	missing: ForeignTrack[]
	playlistId?: string
	error?: string
	at: number
}

export const MAX_TRACKS = 1000
const imports: Import[] = []
let next = 1

/** Le ultime dieci dell'utente, piu' recente prima. */
export function importsOf(userId: number): Import[] {
	return imports.filter((i) => i.userId === userId).slice(-10).reverse()
}

export function startImport(
	user: User,
	name: string,
	source: { deezerPlaylist?: string; tracks?: ForeignTrack[] },
	find: (t: ForeignTrack) => Promise<{ id: string } | undefined> = findTrack
): Import {
	const tracks = (source.tracks ?? []).slice(0, MAX_TRACKS)
	const job: Import = { id: String(next++), userId: user.id, name, state: 'in corso', total: tracks.length, done: 0, found: 0, missing: [], at: Date.now() }
	imports.push(job)
	if (imports.length > 200) imports.shift()
	void (async () => {
		try {
			let ids: string[] = []
			if (source.deezerPlaylist) {
				// Da Deezer non c'e' niente da cercare: sono gia' i nostri brani.
				const dz = await getDzPlaylist(dzPlaylistId(source.deezerPlaylist))
				if (!dz) throw new Error('playlist Deezer non trovata')
				job.name ||= dz.album.name
				ids = dz.tracks.slice(0, MAX_TRACKS).map((t) => t.id)
				job.total = job.done = job.found = ids.length
			} else {
				for (const t of tracks) {
					const hit = await find(t).catch(() => undefined)
					if (hit) {
						ids.push(hit.id)
						job.found++
					} else job.missing.push(t)
					job.done++
				}
			}
			if (!ids.length) throw new Error('nessun brano trovato')
			job.playlistId = create(user, job.name || 'Playlist importata', ids)
			job.state = 'fatta'
		} catch (err) {
			job.state = 'errore'
			job.error = (err as Error).message
		}
	})()
	return job
}
