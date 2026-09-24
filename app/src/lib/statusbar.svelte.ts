/* Il colore della barra di stato (meta theme-color): il fondo delle schede,
 * la tinta della copertina su album, playlist e artista, quella del player
 * quando e' aperto. App.svelte sceglie quale vale e lo scrive nel meta. */
export const BASE = '#121212'
export const statusbar = $state({ page: BASE })

/** "rgb(12 34 56)" (da color.ts) diventa #0c2238: la forma che theme-color
 *  capisce su ogni versione di iOS. */
export function setThemeColor(color: string) {
	const rgb = color.match(/^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/)
	const value = rgb ? '#' + rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : color
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value)
}
