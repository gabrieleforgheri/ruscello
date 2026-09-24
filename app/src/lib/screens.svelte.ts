import { pushOverlay } from './router.svelte.ts'

/* Le schermate che coprono tutto: il player grande, la coda sopra di lui, il
 * testo a tutto schermo. Il tasto indietro le chiude una alla volta. */
export const screens = $state({ player: false, queue: false, lyrics: false })

export function open(which: keyof typeof screens) {
	screens[which] = true
	pushOverlay(() => {
		screens[which] = false
	})
}
