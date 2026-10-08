import { t } from './i18n.ts'
import type { Playlist, Song } from './subsonic.ts'

/* I mix della Home (Daily Mix, per artista, per genere), fatti dal server
 * (src/mixes.ts) una volta al giorno. Si aprono nella pagina playlist, in
 * sola lettura: il loro id comincia per "mx-". */

export type MixCard = { id: string; kind: 'daily' | 'artist' | 'genre' | 'radio' | 'discover' | 'radar'; name: string; artists: string[]; coverArt: string }
export type Mixes = { forYou: MixCard[]; daily: MixCard[]; artist: MixCard[]; genre: MixCard[]; saved: MixCard[] }

export const isMix = (id: string) => id.startsWith('mx-')
/** The radio page of a song (`tr-`) or an artist (`ar-`), like Spotify's "Go to radio". */
export const radioRoute = (seed: string) => ({ name: 'playlist' as const, id: `mx-radio-${seed}` })

export function mixTitle(m: Pick<MixCard, 'kind' | 'name'>) {
	if (m.kind === 'daily') return t('Daily Mix {0}', m.name)
	if (m.kind === 'artist') return t('Mix di {0}', m.name)
	if (m.kind === 'radio') return t('Radio di {0}', m.name)
	if (m.kind === 'discover') return t('Scoperta settimanale')
	if (m.kind === 'radar') return t('Radar delle novità')
	return t('Mix {0}', m.name)
}

export const mixSubtitle = (m: Pick<MixCard, 'artists'>) => (m.artists.length ? t('{0} e altri', m.artists.join(', ')) : '')

/** Il colore della fascia, sempre lo stesso per lo stesso mix. */
const COLORS = ['#1ed760', '#ff6437', '#f573a0', '#4b9cff', '#ffc864', '#b49bc8', '#509bf5', '#e8115b']
export function mixColor(id: string) {
	let h = 0
	for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0
	return COLORS[Math.abs(h) % COLORS.length]!
}

export const mixBand = (m: Pick<MixCard, 'id' | 'kind' | 'name'>) => ({ text: mixTitle(m), color: mixColor(m.id) })

const get = <T>(path: string) =>
	fetch(`/app/api${path}`, { credentials: 'same-origin' }).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
		return r.json() as Promise<T>
	})

export const getMixes = () => get<Mixes>('/mix')

/** "Recommended" under an own playlist; `page` = how many times Refresh was pressed. */
export const getRecommended = (id: string, page: number) => get<{ song: Song[] }>(`/consigliati/${encodeURIComponent(id)}?pagina=${page}`).then((r) => r.song)

/** Un mix come una playlist, per la pagina playlist. */
export async function getMix(id: string): Promise<Playlist & { mix: MixCard; saved: boolean }> {
	const m = await get<MixCard & { songs: Song[]; saved: boolean }>(`/mix/${encodeURIComponent(id)}`)
	return {
		id,
		name: mixTitle(m),
		comment: mixSubtitle(m),
		coverArt: m.coverArt,
		songCount: m.songs.length,
		duration: m.songs.reduce((n, s) => n + (s.duration ?? 0), 0),
		entry: m.songs,
		mix: m,
		saved: m.saved
	}
}

export const saveMix = (id: string, on: boolean) =>
	fetch(`/app/api/mix/${encodeURIComponent(id)}/salva`, { method: on ? 'POST' : 'DELETE', credentials: 'same-origin' }).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
	})
