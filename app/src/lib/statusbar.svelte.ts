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
	// iOS 26 nell'app installata colora la barra di stato col fondo della
	// pagina, non con theme-color: col player aperto restava scura sopra la
	// copertina rossa (screenshot dell'owner, 24/09). Si cambiano tutti e due.
	document.documentElement.style.setProperty('--canvas', value)
}

/* La fascia vuota in fondo (WebKit bug 301108). Un'app aggiunta alla Home
 * quando la barra era ancora "black-translucent" la tiene cosi' finche' non
 * la si reinstalla: iOS legge quel meta solo all'installazione. In quel caso
 * l'app e' disegnata da sotto la barra di stato (safe-area top > 0) ma e'
 * piu' bassa dello schermo, e la parte che manca in fondo copre gia' la
 * barretta di iPhone: aggiungere anche il margine di sicurezza raddoppiava
 * lo spazio vuoto sotto le schede. */
export function fixBottomBand() {
	const probe = document.createElement('div')
	probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top)'
	document.body.append(probe)
	const top = parseFloat(getComputedStyle(probe).paddingTop) || 0
	probe.remove()
	const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
	const full = innerWidth < innerHeight ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
	const short = full - innerHeight
	const band = standalone && top > 0 && short > 20
	document.documentElement.style.setProperty('--safe-bottom', band ? '0px' : 'env(safe-area-inset-bottom, 0px)')
}
