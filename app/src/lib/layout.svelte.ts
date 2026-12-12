/* Come si presenta l'app: telefono, tablet (colonna a sinistra) o computer.
 * "Computer" = schermo largo e un mouse (hover + puntatore fine): li' c'e',
 * come Spotify desktop, la barra con Home e Cerca in alto, la libreria a
 * sinistra, il pannello a destra (in riproduzione, coda o testo), la barra
 * dei comandi in basso al posto del mini player, le colonne negli elenchi, i
 * menu al centro. Un iPad in orizzontale resta "tablet": ha il dito, non il
 * mouse. */

type Panel = null | 'now' | 'queue' | 'lyrics' | 'devices'
const PANEL = 'yg-music:pannello'
const wideQuery = matchMedia('(min-width: 768px)')
const desktopQuery = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)')

const WIDTHS = 'yg-music:larghezze'
/** Side panel widths on desktop, dragged by their edge (Resizer.svelte).
 *  The library below LIB_SNAP collapses to a column of covers (LIB_ICONS). */
export const LIB_ICONS = 72
export const LIB_SNAP = 160
export const LIB_MIN = 240
export const LIB_MAX = 600
export const PANEL_MIN = 280
export const PANEL_MAX = 560
/** the middle panel never gets narrower than this */
export const MAIN_MIN = 400

let saved: string | null = null
let widths: { lib?: number; panel?: number } = {}
try {
	saved = localStorage.getItem(PANEL)
	widths = JSON.parse(localStorage.getItem(WIDTHS) ?? '{}')
} catch {}

export const layout = $state({
	wide: wideQuery.matches,
	desktop: desktopQuery.matches,
	/** il pannello a destra, solo sul computer; come Spotify parte aperto su "in riproduzione" */
	panel: (saved === 'none' ? null : (saved ?? 'now')) as Panel,
	/** "in riproduzione" allargato a tutta la finestra (ExpandedNow), sopra tutto tranne la barra dei comandi */
	expanded: false,
	libWidth: Number(widths.lib) || 300,
	panelWidth: Number(widths.panel) || 340
})

export function saveWidths() {
	try {
		localStorage.setItem(WIDTHS, JSON.stringify({ lib: layout.libWidth, panel: layout.panelWidth }))
	} catch {}
}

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
