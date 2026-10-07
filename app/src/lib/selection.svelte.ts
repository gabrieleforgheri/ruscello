import { untrack } from 'svelte'
import type { Song } from './subsonic.ts'
import { player } from './player.svelte.ts'
import { library, isOwn } from './library.svelte.ts'
import { openContextMenu, type MenuItem } from './contextmenu.svelte.ts'
import { addToPlaylist, newPlaylist } from './save.ts'
import { go } from './router.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t, tn } from './i18n.ts'
import { pick, SONGS } from './selection.ts'
import { share, songRoute } from './share.ts'
import { radioRoute } from './mixes.ts'
import { hiddenState, isHiddenIn, isSnoozed, isTasteExcluded, toggleHiddenIn, toggleSnooze, toggleTaste } from './hidden.svelte.ts'
import { openSheet } from './sheet.svelte.ts'
import CreditsCard from '../components/CreditsCard.svelte'

/* The selected rows of a track list on the computer (SongRow `select`), like
 * Spotify desktop: a click selects, a double-click plays; right-click, ⋯ and
 * dragging act on all the selected songs. One list at a time holds a selection;
 * clicking outside the rows or Esc clears it, Delete removes from the page's
 * own playlist. Each page makes one in its <script>. */

let active: Selection | undefined
/** The rows being dragged and their list, so a playlist can reorder its own rows on drop. */
let dragging: { from: Selection; at: number[] } | undefined
addEventListener('dragend', () => (dragging = undefined))
export const dragged = () => dragging

/** ⌘A: every row of the list holding the selection, or of the list on screen in the middle
 *  (a click on its first row makes it the active one). */
export function selectAll() {
	if (!active) [...document.querySelectorAll<HTMLElement>('main .drow[draggable=true]')].find((x) => x.checkVisibility() && x.getBoundingClientRect().width > 0)?.click()
	active?.all()
}

addEventListener('pointerdown', (e) => {
	if (!(e.target as Element).closest?.('.drow, [role=menu]')) active?.clear()
})
addEventListener('keydown', (e) => {
	if (!active?.sel.size || (e.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) return
	if (e.key === 'Escape') active.clear()
	else if (e.key === 'Delete' || e.key === 'Backspace') {
		const remove = active.removal()
		if (remove) (e.preventDefault(), remove())
	}
})

export class Selection {
	sel = $state(new Set<number>())
	#anchor = -1
	#songs: () => Song[]
	#remove?: (at: number[]) => (() => void) | undefined
	#list?: () => { id: string; title: string } | undefined

	/** `songs`: the rows' songs in display order. `remove`: for the selected rows,
	 *  how to take them out of this playlist, or nothing when it does not apply. */
	constructor(songs: () => Song[], opts: { remove?: (at: number[]) => (() => void) | undefined; list?: () => { id: string; title: string } | undefined } = {}) {
		this.#songs = songs
		this.#remove = opts.remove
		this.#list = opts.list
		// another order, a filter or a removal: the row numbers mean other songs
		$effect(() => {
			songs()
			untrack(() => this.clear())
		})
		$effect(() => () => {
			if (active === this) active = undefined
		})
	}

	clear() {
		if (this.sel.size) this.sel = new Set()
		this.#anchor = -1
	}

	#set(next: { sel: Set<number>; anchor: number }) {
		if (active !== this) active?.clear()
		active = this
		this.sel = next.sel
		this.#anchor = next.anchor
	}

	/** Right-click or drag on a row outside the selection: that row alone. */
	#hold(i: number) {
		if (!this.sel.has(i)) this.#set({ sel: new Set([i]), anchor: i })
	}

	#at = () => [...this.sel].sort((a, b) => a - b)
	#picked = () => {
		const all = this.#songs()
		return this.#at().flatMap((i) => (all[i] ? [all[i]] : []))
	}

	all() {
		const n = this.#songs().length
		if (n) this.#set({ sel: new Set(Array.from({ length: n }, (_, i) => i)), anchor: 0 })
	}

	/** Just this row selected (a shared song link opening its album). */
	only(i: number) {
		this.#set({ sel: new Set([i]), anchor: i })
	}

	removal() {
		return this.#remove?.(this.#at())
	}

	row(i: number) {
		return {
			on: this.sel.has(i),
			click: (e: MouseEvent) => this.#set(pick(this.sel, this.#anchor, i, e)),
			menu: (e: MouseEvent) => {
				this.#hold(i)
				openContextMenu(e, this.#items())
			},
			drag: (e: DragEvent) => {
				this.#hold(i)
				const songs = this.#picked()
				if (!e.dataTransfer || !songs.length) return
				e.dataTransfer.setData(SONGS, JSON.stringify(songs.map((s) => s.id)))
				// copy onto a library playlist, move inside the own playlist it came from
				e.dataTransfer.effectAllowed = 'copyMove'
				dragging = { from: this, at: this.#at() }
				// the label under the pointer, like Spotify: the title, or how many
				const pill = Object.assign(document.createElement('div'), { className: 'drag-pill', textContent: songs.length === 1 ? songs[0].title : tn(songs.length, '1 brano', '{0} brani') })
				document.body.append(pill)
				e.dataTransfer.setDragImage(pill, -12, -12)
				setTimeout(() => pill.remove())
			}
		}
	}

	#items(): (MenuItem | null)[] {
		const songs = this.#picked()
		const ids = songs.map((s) => s.id)
		const one = songs.length === 1 ? songs[0] : undefined
		const liked = songs.every((s) => library.has(s))
		const remove = this.removal()
		const mine = library.playlists.filter(isOwn)
		return [
			{ icon: 'list', label: t('Aggiungi alla coda'), run: () => (player.enqueue(songs, 'last'), toast(t('Aggiunto alla coda'))) },
			{ icon: 'queue', label: t('Riproduci dopo'), run: () => (player.enqueue(songs, 'next'), toast(t('Riproduci dopo'))) },
			{ icon: liked ? 'heart-fill' : 'heart', accent: liked, label: liked ? t('Rimuovi dai brani che ti piacciono') : t('Aggiungi ai brani che ti piacciono'), run: () => library.setLiked(songs, !liked) },
			...(remove ? [{ icon: 'minus-circle', label: t('Rimuovi da questa playlist'), run: remove } satisfies MenuItem] : []),
			{
				icon: 'plus',
				label: t('Aggiungi a una playlist'),
				sub: [{ icon: 'plus', label: t('Nuova playlist'), run: () => newPlaylist(ids) }, ...(mine.length ? [null] : []), ...mine.map((p): MenuItem => ({ icon: 'playlist', label: p.name, run: () => addToPlaylist(p.id, p.name, ids) }))]
			},
			...(one ? [null, { icon: 'radio', label: t('Vai alla radio del brano'), run: () => go(radioRoute(one.id)) } satisfies MenuItem] : []),
			...(one?.artistId || one?.albumId ? [null] : []),
			...(one?.artistId ? [{ icon: 'artist', label: t("Vai all'artista"), run: () => go({ name: 'artist', id: one.artistId! }) } satisfies MenuItem] : []),
			...(one?.albumId ? [{ icon: 'album', label: t("Vai all'album"), run: () => go({ name: 'album', id: one.albumId! }) } satisfies MenuItem] : []),
			...(one ? hideItems(one, this.#list?.()) : []),
			...(one ? [{ icon: 'note', label: t('Mostra i crediti'), run: () => openSheet(CreditsCard, { song: one, full: true }) } satisfies MenuItem] : []),
			...(one && songRoute(one) ? [null, { icon: 'share', label: t('Copia il link del brano'), run: () => share(songRoute(one)!, one.title) } satisfies MenuItem] : [])
		]
	}
}

/** "Hide song" (in an album or a playlist not one's own), "Snooze", taste profile: like Spotify. */
function hideItems(song: Song, list?: { id: string; title: string }): (MenuItem | null)[] {
	return [
		null,
		...(list ? [{ icon: 'minus-circle', label: isHiddenIn(list.id, song.id) ? t('Mostra il brano') : t('Nascondi il brano'), run: () => toggleHiddenIn(list, song) } satisfies MenuItem] : []),
		{ icon: 'clock', label: isSnoozed(song.id) ? t('Annulla il posticipo') : t('Posticipa per {0} giorni', hiddenState.snoozeDays), run: () => toggleSnooze(song) },
		{ icon: 'minus-circle', label: isTasteExcluded(song.id) ? t('Includi nel profilo dei gusti') : t('Escludi dal profilo dei gusti'), run: () => toggleTaste(song) }
	]
}
