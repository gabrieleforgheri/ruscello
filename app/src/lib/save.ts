import { api, type Song } from './subsonic.ts'
import { library } from './library.svelte.ts'
import { closeSheet, openSheet } from './sheet.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import SaveTo from '../components/SaveTo.svelte'
import NamePrompt from '../components/NamePrompt.svelte'

/** Il + accanto a un brano, come Spotify: il primo tocco lo mette nei brani
 *  che ti piacciono; quando e' gia' salvato apre "Aggiungi alla playlist"
 *  (SaveTo), dove si toglie anche dai preferiti. */
export function saveSong(song: Song) {
	if (!library.has(song)) library.toggle({ kind: 'song', value: song })
	else openSheet(SaveTo, { song })
}

/** Adds songs to one of the user's playlists (sheet, right-click menu, drag and drop). */
export async function addToPlaylist(id: string, name: string, ids: string[]) {
	try {
		await api('updatePlaylist', { playlistId: id, songIdToAdd: ids })
	} catch {
		toast(t('Non è stato possibile salvare'))
		return false
	}
	toast(t('Aggiunto a {0}', name))
	library.refreshPlaylists()
	return true
}

/** "New playlist" holding these songs: asks for the name, then closes `sheets`
 *  sheets (the name prompt, plus the one it was opened from). */
export function newPlaylist(ids: string[], sheets = 1) {
	openSheet(NamePrompt, {
		title: t('Dai un nome alla playlist'),
		initial: t('La mia playlist n. {0}', library.playlists.filter((p) => !p.id.startsWith('dp-')).length + 1),
		confirm: t('Crea'),
		onsave: async (name: string) => {
			await api('createPlaylist', { name, songId: ids })
			toast(t('Aggiunto a {0}', name))
			await library.refreshPlaylists()
			closeSheet()
			if (sheets > 1) setTimeout(closeSheet, 300)
		}
	})
}
