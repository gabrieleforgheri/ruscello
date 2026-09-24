import { popOverlay, pushOverlay } from './router.svelte.ts'
/* Il menu laterale (SideMenu.swift), aperto dall'iniziale in cima alla Home. */
export const menu = $state({ open: false })
export function openMenu() {
	menu.open = true
	pushOverlay(() => {
		menu.open = false
	})
}
export const closeMenu = popOverlay
