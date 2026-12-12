import { lang, t } from './i18n.ts'
import { me } from './me.svelte.ts'
import type { Playlist, Song } from './subsonic.ts'
import { hasWords, norm, words } from './sorting.ts'
export { daylistCover } from './daylist-cover.ts'

/* I mix della Home (Daily Mix, per artista, per genere), fatti dal server
 * (src/mixes.ts) una volta al giorno. Si aprono nella pagina playlist, in
 * sola lettura: il loro id comincia per "mx-". */

export type MixCard = { id: string; kind: 'daily' | 'artist' | 'genre' | 'radio' | 'discover' | 'radar' | 'repeat' | 'rewind' | 'chart' | 'blend' | 'daylist'; name: string; artists: string[]; coverArt: string; featured?: boolean; daylist?: Daylist }
/** The daylist's words (src/daylist.ts): the title is made here, in the phone's language. */
export type Daylist = { part: 'earlyMorning' | 'morning' | 'afternoon' | 'evening' | 'night' | 'lateNight'; weekday: number; genres: string[]; mood?: 'upbeat' | 'chill'; decade?: number }
/** `repeat` (On Repeat, Repeat Rewind), `charts` (Spotify's Top 50, every country) and `savedMore`
 *  (the saved ones of those kinds) are keys of their own: the native 2.0.2 cannot read new kinds. */
export type Mixes = { forYou: MixCard[]; repeat: MixCard[]; charts: MixCard[]; daily: MixCard[]; artist: MixCard[]; genre: MixCard[]; saved: MixCard[]; savedMore: MixCard[]; blends: MixCard[]; daylist: MixCard | null }
export const NO_MIXES: Mixes = { forYou: [], repeat: [], charts: [], daily: [], artist: [], genre: [], saved: [], savedMore: [], blends: [], daylist: null }

export const isMix = (id: string) => id.startsWith('mx-')
/** The "Show all" page of the charts shelf: the `albums` route with this as its type (Albums.svelte). */
export const CHARTS = 'classifiche'
/** The radio page of a song (`tr-`) or an artist (`ar-`), like Spotify's "Go to radio". */
export const radioRoute = (seed: string) => ({ name: 'playlist' as const, id: `mx-radio-${seed}` })

const regions = { it: new Intl.DisplayNames(['it'], { type: 'region' }), en: new Intl.DisplayNames(['en'], { type: 'region' }) }
/** "Italia" from `it`; the code itself when the browser does not know it. */
function country(code: string, language: 'it' | 'en' = lang) {
	try {
		return regions[language].of(code.toUpperCase()) ?? code
	} catch {
		return code
	}
}

const PART_WORDS = { earlyMorning: 'mattina presto|daylist', morning: 'mattina|daylist', afternoon: 'pomeriggio|daylist', evening: 'sera|daylist', night: 'notte|daylist', lateNight: 'notte fonda|daylist' }
const WEEKDAY_WORDS = ['lunedì|daylist', 'martedì|daylist', 'mercoledì|daylist', 'giovedì|daylist', 'venerdì|daylist', 'sabato|daylist', 'domenica|daylist']
/** "{weekday} {time of day}", like Spotify's daylist: "lunedì pomeriggio". */
export const daylistWhen = (d: Daylist) => `${t(WEEKDAY_WORDS[d.weekday] ?? '')} ${t(PART_WORDS[d.part])}`
/** The daylist's title, Spotify's way: genres, mood, decade, weekday, time of day, lower case. */
export function daylistTitle(d: Daylist) {
	const mood = d.mood === 'upbeat' ? t('carico|daylist') : d.mood === 'chill' ? t('tranquillo|daylist') : ''
	const decade = d.decade ? (d.decade >= 2000 ? t('anni {0}|daylist', d.decade) : t("anni '{0}|daylist", String(d.decade).slice(2))) : ''
	return [...d.genres, mood, decade, daylistWhen(d)].filter(Boolean).join(' ').toLowerCase()
}
/** The daylist's cover id: drawn by coverUrl, not asked to the server. */
const daylistArt = (m: MixCard): MixCard => (m.kind === 'daylist' && m.daylist ? { ...m, coverArt: `dl:${m.daylist.part}` } : m)

export function mixTitle(m: Pick<MixCard, 'kind' | 'name' | 'daylist'>) {
	if (m.kind === 'daylist') return m.daylist ? daylistTitle(m.daylist) : 'daylist'
	if (m.kind === 'blend') return t('{0} + {1}', me.name, m.name)
	if (m.kind === 'repeat') return 'On Repeat'
	if (m.kind === 'rewind') return 'Repeat Rewind'
	if (m.kind === 'chart') return t('Top 50 - {0}', m.name === 'global' ? 'Global' : country(m.name))
	if (m.kind === 'daily') return t('Daily Mix {0}', m.name)
	if (m.kind === 'artist') return t('Mix di {0}', m.name)
	if (m.kind === 'radio') return t('Radio di {0}', m.name)
	if (m.kind === 'discover') return t('Scoperta settimanale')
	if (m.kind === 'radar') return t('Radar delle novità')
	return t('Mix {0}', m.name)
}

/** The mixes made for the user that a search names, for the Search page (owner 12/10/2026:
 *  "top 50 italia" must find the playlist, not songs). `list`: every word of the query is in the
 *  title; a chart also answers to its country in the other language ("top 50 italy"). `top`: the
 *  main result, when the query is a whole title or has at least two words. */
export function findMixes(all: Mixes, query: string): { list: MixCard[]; top?: MixCard } {
	const seen = new Set<string>()
	const cards = [...(all.daylist ? [all.daylist] : []), ...all.forYou, ...all.repeat, ...all.blends, ...all.daily, ...all.artist, ...all.genre, ...all.charts, ...all.saved, ...all.savedMore].filter((m) => !seen.has(m.id) && seen.add(m.id))
	// "daylist" finds it, like on Spotify
	const text = (m: MixCard) => `${mixTitle(m)} ${m.kind === 'daylist' ? 'daylist' : ''} ${m.kind === 'chart' && m.name !== 'global' ? country(m.name, lang === 'it' ? 'en' : 'it') : ''}`
	const list = cards.filter((m) => hasWords(text(m), query))
	const exact = list.find((m) => norm(mixTitle(m)) === norm(query.trim()))
	return { list, top: exact ?? (words(query).length >= 2 ? list[0] : undefined) }
}

export const mixSubtitle = (m: Pick<MixCard, 'artists'>) => (m.artists.length ? t('{0} e altri', m.artists.join(', ')) : '')

/** Il colore della fascia, sempre lo stesso per lo stesso mix. */
const COLORS = ['#1ed760', '#ff6437', '#f573a0', '#4b9cff', '#ffc864', '#b49bc8', '#509bf5', '#e8115b']
export function mixColor(id: string) {
	let h = 0
	for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0
	return COLORS[Math.abs(h) % COLORS.length]!
}

export const mixBand = (m: Pick<MixCard, 'id' | 'kind' | 'name' | 'daylist'>) => (m.kind === 'daylist' ? undefined : { text: mixTitle(m), color: mixColor(m.id) })

const get = <T>(path: string) =>
	fetch(`/app/api${path}`, { credentials: 'same-origin' }).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
		return r.json() as Promise<T>
	})

// an older server (or a saved answer) can miss the newer keys
export const getMixes = () =>
	get<Partial<Mixes> & { savedDaylist?: boolean }>('/mix').then((m): Mixes => {
		const daylist = m.daylist ? daylistArt(m.daylist) : null
		return { ...NO_MIXES, ...m, daylist, saved: [...(daylist && m.savedDaylist ? [daylist] : []), ...(m.saved ?? [])] }
	})

/** "Recommended" under an own playlist; `page` = how many times Refresh was pressed. */
export const getRecommended = (id: string, page: number) => get<{ song: Song[] }>(`/consigliati/${encodeURIComponent(id)}?pagina=${page}`).then((r) => r.song)

/** Un mix come una playlist, per la pagina playlist. */
export async function getMix(id: string): Promise<Playlist & { mix: MixCard; saved: boolean }> {
	const m = daylistArt(await get<MixCard & { songs: Song[]; saved: boolean; match?: number }>(`/mix/${encodeURIComponent(id)}`)) as MixCard & { songs: Song[]; saved: boolean; match?: number }
	return {
		id,
		name: mixTitle(m),
		comment:
			m.kind === 'blend'
				? t('Gusti in comune al {0}%', m.match ?? 0)
				: m.kind === 'daylist' && m.daylist
					? t('{0}: quello che ascolti di solito a quest’ora, con {1} e altri. Cambia più volte al giorno.', daylistWhen(m.daylist), m.artists.join(', '))
					: mixSubtitle(m),
		coverArt: m.coverArt,
		songCount: m.songs.length,
		duration: m.songs.reduce((n, s) => n + (s.duration ?? 0), 0),
		entry: m.songs,
		mix: m,
		saved: m.saved
	}
}

/** Blend: an invite link to send, its page, accepting it, leaving (src/blends.ts). */
export async function blendInvite(): Promise<string> {
	const r = await fetch('/app/api/blend/invito', { method: 'POST', credentials: 'same-origin' })
	if (!r.ok) throw new Error(String(r.status))
	return `${location.origin}/app/blend/${((await r.json()) as { token: string }).token}`
}
export const blendInviteOf = (token: string) => get<{ from: { name: string; avatar: string | null }; mine: boolean }>(`/blend/invito/${encodeURIComponent(token)}`)
export async function acceptBlend(token: string): Promise<string> {
	const r = await fetch(`/app/api/blend/invito/${encodeURIComponent(token)}`, { method: 'POST', credentials: 'same-origin' })
	if (!r.ok) throw new Error(String(r.status))
	return ((await r.json()) as { id: string }).id
}
export const leaveBlend = (id: string) => fetch(`/app/api/blend/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' })

export const saveMix = (id: string, on: boolean) =>
	fetch(`/app/api/mix/${encodeURIComponent(id)}/salva`, { method: on ? 'POST' : 'DELETE', credentials: 'same-origin' }).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
	})
