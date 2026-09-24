import type { Component } from 'svelte'
import { popOverlay, pushOverlay } from './router.svelte.ts'

/* I menu che salgono dal basso (SlideUpSheet.swift): uno sopra l'altro, uno
 * solo contenitore in App (Sheets.svelte). Il tasto indietro li chiude. */
type Open = { key: number; component: Component<any>; props: Record<string, unknown>; closing: boolean }
export const sheets = $state<Open[]>([])
let key = 0

export function openSheet<P extends Record<string, unknown>>(component: Component<P>, props: P) {
	const item = { key: ++key, component, props, closing: false }
	sheets.push(item)
	pushOverlay(() => {
		const s = sheets.find((x) => x.key === item.key)
		if (!s) return
		s.closing = true
		setTimeout(() => {
			const i = sheets.findIndex((x) => x.key === item.key)
			if (i >= 0) sheets.splice(i, 1)
		}, 260)
	})
}

export const closeSheet = popOverlay
