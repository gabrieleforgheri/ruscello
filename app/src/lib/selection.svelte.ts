import { untrack } from 'svelte'
import type { Song } from './subsonic.ts'
import { openContextMenu } from './contextmenu.svelte.ts'
import { tn } from './i18n.ts'
import { pick, SONGS } from './selection.ts'
import { songMenuItems } from './menus.ts'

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

	#items() {
		return songMenuItems(this.#picked(), { remove: this.removal(), list: this.#list?.() })
	}
}
