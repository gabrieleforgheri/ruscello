import type { IconName } from '../components/Icon.svelte'
import { popOverlay, pushOverlay } from './router.svelte.ts'

/* Il menu del tasto destro sul computer, come Spotify desktop: accanto al
 * puntatore, non un foglio al centro. Uno strato come gli altri (pushOverlay):
 * Esc e il tasto indietro lo chiudono. `null` fra le voci e' una riga. */
export type MenuItem = { icon: IconName; label: string; run?: () => unknown; accent?: boolean; danger?: boolean; external?: boolean; sub?: (MenuItem | null)[] }
export const contextMenu = $state<{ x: number; y: number; items: (MenuItem | null)[] }>({ x: 0, y: 0, items: [] })

export function openContextMenu(e: MouseEvent, items: (MenuItem | null)[]) {
	e.preventDefault()
	if (contextMenu.items.length) popOverlay()
	Object.assign(contextMenu, { x: e.clientX, y: e.clientY, items })
	pushOverlay(() => {
		contextMenu.items = []
	})
}
