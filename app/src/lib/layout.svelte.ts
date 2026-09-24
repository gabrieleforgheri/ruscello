/* Come si presenta l'app: telefono, tablet (colonna a sinistra) o computer.
 * "Computer" = schermo largo e un mouse (hover + puntatore fine): li' c'e' la
 * barra dei comandi in basso al posto del mini player, il pannello a destra
 * per coda e testi, le colonne negli elenchi, i menu al centro. Un iPad in
 * orizzontale resta "tablet": ha il dito, non il mouse. */

const wideQuery = matchMedia('(min-width: 768px)')
const desktopQuery = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)')

export const layout = $state({
	wide: wideQuery.matches,
	desktop: desktopQuery.matches,
	/** il pannello a destra, solo sul computer */
	panel: null as null | 'queue' | 'lyrics'
})

function update() {
	layout.wide = wideQuery.matches
	layout.desktop = desktopQuery.matches
	document.documentElement.classList.toggle('desktop', layout.desktop)
	if (!layout.desktop) layout.panel = null
}
wideQuery.addEventListener('change', update)
desktopQuery.addEventListener('change', update)
update()

export function togglePanel(which: 'queue' | 'lyrics') {
	layout.panel = layout.panel === which ? null : which
}
