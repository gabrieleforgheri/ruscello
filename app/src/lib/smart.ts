import { player } from './player.svelte.ts'
import { library } from './library.svelte.ts'
import { api } from './subsonic.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import * as Q from './queue.ts'

/* Il "+" e il "-" dello Smart Shuffle sul brano consigliato in corso, come
 * Spotify. Il "-" lo nasconde dai consigli di quella playlist, per l'utente e
 * su tutti i suoi dispositivi (src/mixes.ts); Impostazioni li elenca. */

export const hidden = (method: 'POST' | 'DELETE', contesto: string, id: string) =>
	fetch('/app/api/nascosti', {
		method,
		credentials: 'same-origin',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ contesto, id })
	}).then((r) => {
		if (!r.ok) throw new Error(String(r.status))
	})

export async function rejectSuggestion() {
	const e = Q.current(player.q)
	const context = player.context
	if (!e?.suggested || !context?.id) return
	player.next()
	try {
		await hidden('POST', context.id, e.song.id)
		toast(t('Non verrà più consigliato in {0}', context.title), {
			label: t('Annulla'),
			run: () => hidden('DELETE', context.id!, e.song.id).catch(() => toast(t('Non è stato possibile salvare')))
		})
	} catch {
		toast(t('Non è stato possibile salvare'))
	}
}

/** In una playlist tua il brano entra nella playlist; nei "Brani che ti
 *  piacciono" e nelle playlist di Deezer (che non si modificano) diventa un "mi piace". */
export async function keepSuggestion() {
	const e = Q.current(player.q)
	const context = player.context
	if (!e?.suggested || !context?.id) return
	if (context.kind === 'playlist' && !context.id.startsWith('dp-')) {
		try {
			await api('updatePlaylist', { playlistId: context.id, songIdToAdd: e.song.id })
			toast(t('Aggiunto a {0}', context.title))
			library.refreshPlaylists()
		} catch {
			return toast(t('Non è stato possibile salvare'))
		}
	} else if (!library.has(e.song)) library.toggle({ kind: 'song', value: e.song })
	player.keep(e.key)
}
