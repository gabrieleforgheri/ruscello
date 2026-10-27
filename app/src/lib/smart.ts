import { player, type Context } from './player.svelte.ts'
import { library } from './library.svelte.ts'
import { api, type Song } from './subsonic.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import * as Q from './queue.ts'

/* Il "+" e il "-" dello Smart Shuffle, come Spotify, dal player grande e dalle
 * righe consigliate di una pagina. Il "-" nasconde il brano dai consigli di
 * quella playlist, per l'utente e su tutti i suoi dispositivi (src/mixes.ts);
 * Impostazioni li elenca. Il "+" lo mette nella playlist e ne chiede altri 3
 * simili, che entrano fra i consigli. */

export const hidden = (method: 'POST' | 'DELETE', contesto: string, id: string) =>
	fetch('/app/api/nascosti', {
		method,
		credentials: 'same-origin',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ contesto, id })
	}).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
	})

const fromHere = (context: Context) => player.isFrom(context)

export async function hideSuggestion(song: Song, context: Context) {
	if (!context.id) return
	if (fromHere(context)) for (const e of player.upcoming) if (e.suggested && e.song.id === song.id) player.remove(e.key)
	try {
		await hidden('POST', context.id, song.id)
		toast(t('Non verrà più consigliato in {0}', context.title), {
			label: t('Annulla|undo'),
			run: () => hidden('DELETE', context.id!, song.id).catch(() => toast(t('Non è stato possibile salvare')))
		})
	} catch {
		toast(t('Non è stato possibile salvare'))
	}
}

/** In una playlist tua il brano entra nella playlist; nei "Brani che ti
 *  piacciono" e nelle playlist di Deezer (che non si modificano) diventa un
 *  "mi piace". Restituisce i 3 simili consigliati al suo posto, undefined se non
 *  si e' potuto salvare. */
export async function addSuggestion(song: Song, context: Context): Promise<Song[] | undefined> {
	if (!context.id) return
	// with a slow network the "+" tapped again before the answer put the song in the playlist again
	const busy = `${context.id}/${song.id}`
	if (adding.has(busy)) return
	adding.add(busy)
	try {
		return await add(song, context as Context & { id: string })
	} finally {
		adding.delete(busy)
	}
}
const adding = new Set<string>()

async function add(song: Song, context: Context & { id: string }): Promise<Song[] | undefined> {
	const own = context.kind === 'playlist' && !context.id.startsWith('dp-')
	try {
		if (own) await api('updatePlaylist', { playlistId: context.id, songIdToAdd: song.id })
		else if (!library.has(song)) await library.toggle({ kind: 'song', value: song })
	} catch {
		toast(t('Non è stato possibile salvare'))
		return
	}
	if (own) library.refreshPlaylists()
	if (fromHere(context)) for (const e of player.q.list) if (e.suggested && e.song.id === song.id) player.keep(e.key)
	const res = await fetch(`/app/api/smart/${encodeURIComponent(context.id)}/simili/${encodeURIComponent(song.id)}`, { credentials: 'same-origin' }).catch(() => undefined)
	const more: Song[] = (res?.ok ? ((await res.json().catch(() => undefined)) as { song?: Song[] } | undefined)?.song : undefined) ?? []
	if (more.length && fromHere(context) && player.smart) player.addSuggestions(more)
	const where = own ? context.title : t('Brani che ti piacciono')
	toast(more.length ? t('Aggiunto a {0}. Ti abbiamo consigliato altri {1} brani simili.', where, more.length) : t('Aggiunto a {0}', where))
	return more
}

/** Il player grande: il consiglio in corso. Il "-" passa anche al brano dopo. */
export function rejectSuggestion() {
	const e = Q.current(player.q)
	if (!e?.suggested || !player.context) return
	player.next()
	hideSuggestion(e.song, player.context)
}

export function keepSuggestion() {
	const e = Q.current(player.q)
	if (e?.suggested && player.context) addSuggestion(e.song, player.context)
}

/** Righe di una pagina con i consigli in mezzo, uno ogni `every`. */
export type PickRow<T> = { pick: false; row: T } | { pick: true; song: Song }
export function interleave<T>(rows: T[], picks: Song[], every = 3): PickRow<T>[] {
	const out: PickRow<T>[] = []
	rows.forEach((row, i) => {
		out.push({ pick: false, row })
		const p = picks[Math.floor(i / every)]
		if ((i + 1) % every === 0 && p) out.push({ pick: true, song: p })
	})
	return out
}
