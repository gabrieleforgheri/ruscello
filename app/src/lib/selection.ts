/* Selecting rows of a track list on the computer, like Spotify desktop:
 * click picks one row, Shift+click the range from the last clicked row,
 * Cmd/Ctrl+click adds or removes one row. The state lives in selection.svelte.ts. */

export type Mods = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }

/** The data type of dragged songs (ids as JSON): a playlist in the library accepts it. */
export const SONGS = 'application/x-yg-songs'

export function pick(sel: ReadonlySet<number>, anchor: number, i: number, e: Mods): { sel: Set<number>; anchor: number } {
	if (e.shiftKey && anchor >= 0) {
		const [a, b] = anchor < i ? [anchor, i] : [i, anchor]
		return { sel: new Set(Array.from({ length: b - a + 1 }, (_, k) => a + k)), anchor }
	}
	if (e.metaKey || e.ctrlKey) {
		const next = new Set(sel)
		if (!next.delete(i)) next.add(i)
		return { sel: next, anchor: i }
	}
	return { sel: new Set([i]), anchor: i }
}

/** Dragging rows to reorder a playlist: the items at `at` (any order) move together, in
 *  their order, to before the item that was at `to` (`list.length` = the end). */
export function moveMany<T>(list: T[], at: number[], to: number): T[] {
	const moving = new Set(at)
	const rest = list.filter((_, i) => !moving.has(i))
	const where = to - at.filter((i) => i < to).length
	return [...rest.slice(0, where), ...list.filter((_, i) => moving.has(i)), ...rest.slice(where)]
}
