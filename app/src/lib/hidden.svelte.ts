import type { Song } from './subsonic.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'

/* Hiding songs like Spotify (owner, 07/10/2026; server: src/library.ts, /app/api/nascosti):
 *   "Hide song" in an album or a playlist that is not yours: greyed and skipped there;
 *   "Snooze" (30 days, a server setting): out of recommendations, Smart Shuffle, mixes, radio, Autoplay;
 *   "Exclude from your taste profile": a song, or an own playlist, no longer shapes recommendations.
 * Only toast and i18n imports: the player reads it (and Connect imports the player). */

type Row = { context: string; song?: Song; playlist?: { id: string; name: string }; where?: string }
export const hiddenState = $state<{ rows: Row[]; loaded: boolean; snoozeDays: number }>({ rows: [], loaded: false, snoozeDays: 30 })

export async function loadHidden() {
	try {
		const r = await fetch('/app/api/nascosti', { credentials: 'same-origin' })
		if (r.ok) Object.assign(hiddenState, await r.json())
		hiddenState.loaded = true
	} catch {}
}
loadHidden()

const has = (context: string, id: string) => hiddenState.rows.some((r) => r.context === context && (r.song?.id === id || r.playlist?.id === id))
export const isHiddenIn = (list: string | undefined, songId: string) => !!list && has(`salta:${list}`, songId)
export const isSnoozed = (songId: string) => has('rimanda', songId)
export const isTasteExcluded = (songId: string) => has('gusto', songId)
export const isPlaylistTasteExcluded = (id: string) => has('gusto-playlist', id)

async function send(method: 'POST' | 'DELETE', contesto: string, id: string) {
	const r = await fetch('/app/api/nascosti', { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ contesto, id }) })
	if (!r.ok) throw new Error(String(r.status))
}

/** Toggles one hiding, with the UI changed at once and an Undo toast. */
async function toggle(context: string, row: Row, id: string, onText: string, offText: string) {
	const on = !has(context, id)
	const before = hiddenState.rows
	hiddenState.rows = on ? [row, ...before] : before.filter((r) => !(r.context === context && (r.song?.id === id || r.playlist?.id === id)))
	try {
		await send(on ? 'POST' : 'DELETE', context, id)
		toast(on ? onText : offText, { label: t('Annulla|undo'), run: () => toggle(context, row, id, onText, offText) })
	} catch {
		hiddenState.rows = before
		toast(t('Non è stato possibile salvare'))
	}
}

export const toggleHiddenIn = (list: { id: string; title: string }, song: Song) =>
	toggle(`salta:${list.id}`, { context: `salta:${list.id}`, song, where: list.title }, song.id, t('Brano nascosto in {0}', list.title), t('Brano di nuovo visibile in {0}', list.title))
export const toggleSnooze = (song: Song) => toggle('rimanda', { context: 'rimanda', song }, song.id, t('Posticipato per {0} giorni', hiddenState.snoozeDays), t('Posticipo annullato'))
export const toggleTaste = (song: Song) => toggle('gusto', { context: 'gusto', song }, song.id, t('Escluso dal tuo profilo dei gusti'), t('Di nuovo nel tuo profilo dei gusti'))
export const togglePlaylistTaste = (p: { id: string; name: string }) =>
	toggle('gusto-playlist', { context: 'gusto-playlist', playlist: p }, p.id, t('Escluso dal tuo profilo dei gusti'), t('Di nuovo nel tuo profilo dei gusti'))
