/* La navigazione, come in Navify (MainTabView.swift) e in Spotify: tre schede,
 * ognuna con la sua pila di pagine che si conserva cambiando scheda;
 * ritoccare la scheda attiva torna in cima.
 *
 * Ogni pagina e' un indirizzo vero (/app/album/12): il server risponde con
 * index.html a ognuno (src/app.ts), e un link o una ricarica riaprono la
 * stessa pagina. La cronologia del browser segue la pila: il tasto indietro di
 * Android e il gesto dal bordo (Stack.svelte) passano entrambi da popstate. */

export type Tab = 'home' | 'search' | 'library'
export type Route =
	| { name: 'home' }
	| { name: 'search' }
	| { name: 'library' }
	| { name: 'album'; id: string; song?: string }
	| { name: 'artist'; id: string }
	| { name: 'playlist'; id: string; key?: string }
	| { name: 'genre'; id: string }
	| { name: 'liked' }
	| { name: 'albums'; id: string; title: string }
	| { name: 'artist-albums'; id: string }
	| { name: 'settings' }
	| { name: 'stats' }
	| { name: 'downloads' }
	| { name: 'history' }
	| { name: 'news' }
	| { name: 'blend'; token: string }
	| { name: 'jam'; id: string }

export type Page = { key: number; route: Route; state: 'enter' | 'idle' | 'leave' }

const ROOT: Record<Tab, Route> = { home: { name: 'home' }, search: { name: 'search' }, library: { name: 'library' } }
/** Quanto dura l'entrata o l'uscita di una pagina (Stack.svelte usa lo stesso). */
export const SLIDE_MS = 320

export function pathOf(route: Route): string {
	const e = encodeURIComponent
	switch (route.name) {
		case 'home': return '/app/'
		case 'search': return '/app/cerca'
		case 'library': return '/app/libreria'
		case 'album': return `/app/album/${e(route.id)}${route.song ? `?brano=${e(route.song)}` : ''}`
		case 'artist': return `/app/artista/${e(route.id)}`
		case 'artist-albums': return `/app/artista/${e(route.id)}/discografia`
		case 'playlist': return `/app/playlist/${e(route.id)}${route.key ? `?chiave=${e(route.key)}` : ''}`
		case 'genre': return `/app/genere/${e(route.id)}`
		case 'albums': return `/app/album-di/${e(route.id)}?titolo=${e(route.title)}`
		case 'liked': return '/app/brani-che-ti-piacciono'
		case 'settings': return '/app/impostazioni'
		case 'stats': return '/app/statistiche'
		case 'downloads': return '/app/scaricati'
		case 'history': return '/app/ascoltati'
		case 'news': return '/app/novita'
		case 'blend': return `/app/blend/${e(route.token)}`
		case 'jam': return `/app/jam/${e(route.id)}`
	}
}

/** Da un indirizzo alla scheda e alla pila che lo mostrano. */
export function parse(path: string, search = ''): { tab: Tab; routes: Route[] } {
	const [a = '', b, c] = path.replace(/^\/app\/?/, '').split('/').map(decodeURIComponent)
	const tab: Tab = ['cerca', 'genere'].includes(a) ? 'search' : ['libreria', 'brani-che-ti-piacciono', 'scaricati'].includes(a) ? 'library' : 'home'
	const routes: Route[] = [ROOT[tab]]
	if (a === 'album' && b) routes.push({ name: 'album', id: b, song: new URLSearchParams(search).get('brano') ?? undefined })
	else if (a === 'artista' && b) {
		routes.push({ name: 'artist', id: b })
		if (c === 'discografia') routes.push({ name: 'artist-albums', id: b })
	} else if (a === 'playlist' && b) routes.push({ name: 'playlist', id: b, key: new URLSearchParams(search).get('chiave') ?? undefined })
	else if (a === 'genere' && b) routes.push({ name: 'genre', id: b })
	else if (a === 'album-di' && b) routes.push({ name: 'albums', id: b, title: new URLSearchParams(search).get('titolo') ?? '' })
	else if (a === 'brani-che-ti-piacciono') routes.push({ name: 'liked' })
	else if (a === 'impostazioni') routes.push({ name: 'settings' })
	else if (a === 'statistiche') routes.push({ name: 'stats' })
	else if (a === 'scaricati') routes.push({ name: 'downloads' })
	else if (a === 'ascoltati') routes.push({ name: 'history' })
	else if (a === 'novita') routes.push({ name: 'news' })
	else if (a === 'blend' && b) routes.push({ name: 'blend', token: b })
	else if (a === 'jam' && b) routes.push({ name: 'jam', id: b })
	return { tab, routes }
}

let key = 0
const page = (route: Route, state: Page['state'] = 'idle'): Page => ({ key: ++key, route, state })
const live = (tab: Tab) => nav.stacks[tab].filter((p) => p.state !== 'leave')

const first = parse(location.pathname, location.search)
export const nav = $state({
	tab: first.tab,
	stacks: {
		home: [page(ROOT.home)],
		search: [page(ROOT.search)],
		library: [page(ROOT.library)],
		[first.tab]: first.routes.map((r) => page(r))
	} as Record<Tab, Page[]>,
	/** Lo spostamento del dito durante il gesto indietro, in pixel. */
	drag: 0
})

// Ogni voce della cronologia sa di quale scheda e a che profondita' e':
// popstate taglia la pila fin li'.
const mark = (tab: Tab, depth: number) => ({ app: true, tab, depth })
history.replaceState(mark(first.tab, first.routes.length - 1), '')

export const top = (tab: Tab = nav.tab) => live(tab).at(-1)!

/* Menu, player grande, coda e menu laterale sono "sopra" la pagina: ognuno
 * aggiunge una voce alla cronologia, cosi' il tasto indietro di Android li
 * chiude prima di cambiare pagina. La voce porta il numero di strati aperti. */
const overlays: (() => void)[] = []
let pending: Route | undefined
/** history.back() calls for overlays not yet answered by popstate: a menu item closes the
 *  menu and then opens a page, and that page must not go back for the menu a second time. */
let backing = 0

export function pushOverlay(close: () => void) {
	overlays.push(close)
	const s = history.state ?? {}
	history.pushState({ ...s, ov: overlays.length }, '')
}

/** Chiude lo strato piu' in alto (tocco fuori, trascinamento, X). */
/** Runs `fn` once the overlays being closed are really closed (their popstate arrived):
 *  a menu item that opens a sheet would otherwise see the menu's "back" close the sheet. */
const afterClose: (() => void)[] = []
export function whenClosed(fn: () => void) {
	if (backing) afterClose.push(fn)
	else fn()
}

export function popOverlay() {
	if (overlays.length > backing) {
		backing++
		history.back()
	}
}

export function go(route: Route) {
	// da un menu o dal player: prima si chiude tutto, poi si apre la pagina
	const open = overlays.length - backing
	if (open > 0 || backing) {
		pending = route
		if (open > 0) {
			backing += open
			history.go(-open)
		}
		return
	}
	// doppio tocco su una card: la stessa pagina due volte chiedeva due "indietro"
	const top = live(nav.tab).at(-1)
	if (top && pathOf(top.route) === pathOf(route)) return
	const p = page(route, 'enter')
	nav.stacks[nav.tab].push(p)
	history.pushState(mark(nav.tab, live(nav.tab).length - 1), '', pathOf(route))
	// due fotogrammi: il primo mette la pagina fuori schermo, il secondo la fa scorrere dentro
	requestAnimationFrame(() => requestAnimationFrame(() => (nav.stacks[nav.tab].find((x) => x.key === p.key)!.state = 'idle')))
}

export function back() {
	if (live(nav.tab).length > 1) history.back()
}

/** Porta la pila a `depth + 1` pagine: l'ultima tolta esce scorrendo, le
 *  altre (un salto di piu' livelli) spariscono subito. */
function trim(tab: Tab, depth: number) {
	const pages = live(tab)
	if (pages.length < depth + 1) {
		// la pila e' piu' corta della voce (si era tornati in cima con la
		// scheda): la si ricostruisce dall'indirizzo
		nav.stacks[tab] = parse(location.pathname, location.search).routes.map((r) => page(r))
		return
	}
	if (pages.length === depth + 1) return
	const gone = pages.slice(depth + 1)
	const last = gone.pop()!
	nav.stacks[tab] = nav.stacks[tab].filter((p) => !gone.includes(p))
	last.state = 'leave'
	nav.drag = 0
	setTimeout(() => {
		nav.stacks[tab] = nav.stacks[tab].filter((p) => p.key !== last.key)
	}, SLIDE_MS)
}

addEventListener('popstate', (e) => {
	const s = e.state as { app?: boolean; tab?: Tab; depth?: number; ov?: number } | null
	const ov = s?.ov ?? 0
	if (overlays.length > ov) {
		backing = Math.max(0, backing - (overlays.length - ov))
		while (overlays.length > ov) overlays.pop()!()
		if (!backing) for (const fn of afterClose.splice(0)) fn()
		if (!ov && pending) {
			const r = pending
			pending = undefined
			go(r)
		}
		return
	}
	if (!s?.app || !s.tab) {
		const r = parse(location.pathname, location.search)
		nav.tab = r.tab
		nav.stacks[r.tab] = r.routes.map((x) => page(x))
		return
	}
	nav.tab = s.tab
	trim(s.tab, s.depth ?? 0)
})

/** Tocco su una scheda: se e' gia' quella attiva si torna in cima. */
export function selectTab(tab: Tab) {
	if (tab === nav.tab) {
		if (live(tab).length === 1) return
		trim(tab, 0)
		history.replaceState(mark(tab, 0), '', pathOf(ROOT[tab]))
		return
	}
	nav.tab = tab
	history.pushState(mark(tab, live(tab).length - 1), '', pathOf(top(tab).route))
}

/* Indietro / Avanti della barra in alto sul computer, come Spotify: spenti
 * quando non c'e' una pagina dell'app prima o dopo. Navigation API dove c'e'
 * (Chrome, Edge, Safari 26.2+); altrimenti restano sempre accesi. */
type Nav = EventTarget & { canGoForward: boolean; currentEntry: { index: number } | null; entries(): { url: string | null; getState(): unknown }[] }
const navApi = (globalThis as { navigation?: Nav }).navigation
export const hist = $state({ back: true, forward: true })
function sync() {
	if (!navApi) return
	const i = navApi.currentEntry?.index ?? 0
	const prev = i > 0 ? navApi.entries()[i - 1]?.url : null
	hist.back = !!prev && new URL(prev).pathname.startsWith('/app')
	// avanti verso un menu gia' chiuso non mostrerebbe niente
	const next = navApi.entries()[i + 1]?.getState() as { ov?: number } | undefined
	hist.forward = navApi.canGoForward && !next?.ov
}
navApi?.addEventListener('currententrychange', sync)
sync()
