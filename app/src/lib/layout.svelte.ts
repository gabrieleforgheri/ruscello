/* Come si presenta l'app: telefono, tablet (colonna a sinistra) o computer.
 * "Computer" = schermo largo e un mouse (hover + puntatore fine): li' c'e',
 * come Spotify desktop, la barra con Home e Cerca in alto, la libreria a
 * sinistra, il pannello a destra (in riproduzione, coda o testo), la barra
 * dei comandi in basso al posto del mini player, le colonne negli elenchi, i
 * menu al centro. Un iPad in orizzontale resta "tablet": ha il dito, non il
 * mouse. */

type Panel = null | 'now' | 'queue' | 'lyrics'
const PANEL = 'yg-music:pannello'
const wideQuery = matchMedia('(min-width: 768px)')
const desktopQuery = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)')

let saved: string | null = null
try {
	saved = localStorage.getItem(PANEL)
} catch {}

export const layout = $state({
	wide: wideQuery.matches,
	desktop: desktopQuery.matches,
	/** il pannello a destra, solo sul computer; come Spotify parte aperto su "in riproduzione" */
	panel: (saved === 'none' ? null : (saved ?? 'now')) as Panel,
	/** "in riproduzione" allargato a tutta la finestra (ExpandedNow), sopra tutto tranne la barra dei comandi */
	expanded: false
})

function update() {
	layout.wide = wideQuery.matches
	layout.desktop = desktopQuery.matches
	document.documentElement.classList.toggle('desktop', layout.desktop)
}
wideQuery.addEventListener('change', update)
desktopQuery.addEventListener('change', update)
update()

export function togglePanel(which: Exclude<Panel, null>) {
	layout.panel = layout.panel === which ? null : which
	try {
		localStorage.setItem(PANEL, layout.panel ?? 'none')
	} catch {}
}
