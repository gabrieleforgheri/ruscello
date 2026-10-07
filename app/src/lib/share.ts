import type { Playlist, Song } from './subsonic.ts'
import { pathOf, type Route } from './router.svelte.ts'
import { layout } from './layout.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'

/* Share and Copy link, like Spotify: the phone opens the system share sheet,
 * the computer copies the link. Links are yG Music's own (owner's choice,
 * 07/10/2026): they open only for people who can log into yrb4g.com. A song
 * has no page here, so its link opens its album with the song highlighted. */

export const songRoute = (s: Song): Route | undefined => (s.albumId ? { name: 'album', id: s.albumId, song: s.id } : undefined)

/** A playlist's link: one's own carries its key, so it opens for others too. */
export const playlistRoute = (p: Playlist): Route => ({ name: 'playlist', id: p.id, key: p.chiave })

/** Whether `share` opens the system sheet (phone, tablet) rather than copying. */
export const sheetShare = () => !layout.desktop && 'share' in navigator

export function share(route: Route, title: string) {
	const url = location.origin + pathOf(route)
	if (sheetShare()) return navigator.share({ title, url }).catch(() => {})
	return navigator.clipboard.writeText(url).then(
		() => toast(t('Link copiato')),
		() => toast(t('Non è stato possibile copiare il link'))
	)
}
