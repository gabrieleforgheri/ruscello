import { player } from './player.svelte.ts'
import { library } from './library.svelte.ts'
import { go, selectTab } from './router.svelte.ts'
import { layout, togglePanel, saveWidths, LIB_ICONS } from './layout.svelte.ts'
import { openSheet } from './sheet.svelte.ts'
import { signOut } from './prefetch.ts'
import { libFilter } from './library-filter.svelte.ts'
import { selectAll } from './selection.svelte.ts'
import { t } from './i18n.ts'
import ShortcutsSheet from '../components/ShortcutsSheet.svelte'

/* Spotify desktop's keyboard shortcuts (support.spotify.com "Keyboard shortcuts"), on the
 * computer only. One table for the keys and the ⌘/ help sheet. Keys go by `e.code`: on a
 * Mac, Alt+S types "ß". The rows of Spotify's page whose keys lost their modifier (plain
 * arrows) keep yG Music's ⌘/Ctrl+arrows; seeking and volume are the desktop app's ones. */

export const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const MOD = mac ? '⌘' : 'Ctrl'
const ALT = mac ? '⌥' : 'Alt'
const SHIFT = mac ? '⇧' : 'Shift'

type Shortcut = { keys: string[]; label: string; match: (e: KeyboardEvent, mod: boolean) => boolean; run: () => void; typing?: boolean }
const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
const altShift = (e: KeyboardEvent, code: string) => e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === code

function library_(filter: 'all' | 'playlist' | 'album' | 'artist') {
	libFilter.value = filter
	if (layout.libWidth <= LIB_ICONS) (layout.libWidth = 300), saveWidths()
}
const focusSearch = () => document.querySelector<HTMLInputElement>('.topbar input[type=search]')?.focus()
/** ⌘F: the "Find in this page" of the page on screen (a lens to open, or a field). */
function find() {
	// the page in the middle first (the newest page of a stack is the last one), then the library column
	const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((x) => x.checkVisibility() && x.getBoundingClientRect().width > 0)
	const el = shown('main [data-find]').at(-1) ?? shown('.lib-side [data-find]')[0]
	if (el instanceof HTMLInputElement) el.focus()
	else el?.click()
}
/** ⌥J: the right-click menu of the focused row or card, next to it. */
function contextMenu() {
	const el = document.activeElement as HTMLElement | null
	if (!el || el === document.body) return
	const r = el.getBoundingClientRect()
	el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 24, clientY: r.top + r.height / 2 }))
}

export const SHORTCUTS: { title: string; rows: Shortcut[] }[] = [
	{
		title: t('Riproduzione'),
		rows: [
			{ keys: [t('Spazio|tasto')], label: t('Riproduci / metti in pausa'), match: (e) => e.code === 'Space' && plain(e), run: () => player.toggle() },
			{ keys: [MOD, '→'], label: t('Brano successivo'), match: (e, m) => m && !e.shiftKey && e.key === 'ArrowRight', run: () => player.next() },
			{ keys: [MOD, '←'], label: t('Brano precedente'), match: (e, m) => m && !e.shiftKey && e.key === 'ArrowLeft', run: () => player.previous() },
			{ keys: [SHIFT, '→'], label: t('Avanti di 5 secondi'), match: (e) => e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'ArrowRight', run: () => player.seek(player.time + 5) },
			{ keys: [SHIFT, '←'], label: t('Indietro di 5 secondi'), match: (e) => e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'ArrowLeft', run: () => player.seek(Math.max(0, player.time - 5)) },
			{ keys: mac ? [ALT, 'S'] : [MOD, 'S'], label: t('Riproduzione casuale'), match: (e, m) => (mac ? e.altKey && !e.shiftKey && !e.metaKey : m && !e.shiftKey && !e.altKey) && e.code === 'KeyS', run: () => player.toggleShuffle() },
			{ keys: mac ? [ALT, 'R'] : [MOD, 'R'], label: t('Ripeti'), match: (e, m) => (mac ? e.altKey && !e.shiftKey && !e.metaKey : m && !e.shiftKey && !e.altKey) && e.code === 'KeyR', run: () => player.cycleRepeat() },
			{ keys: [MOD, '↑'], label: t('Alza il volume'), match: (e, m) => m && e.key === 'ArrowUp', run: () => player.setVolume(player.volume + 0.1) },
			{ keys: [MOD, '↓'], label: t('Abbassa il volume'), match: (e, m) => m && e.key === 'ArrowDown', run: () => player.setVolume(player.volume - 0.1) },
			{ keys: ['M'], label: t('Disattiva / riattiva l’audio'), match: (e) => e.code === 'KeyM' && plain(e), run: () => player.toggleMute() },
			{ keys: [ALT, SHIFT, 'B'], label: t('Mi piace / non mi piace più'), match: (e) => altShift(e, 'KeyB'), run: () => player.current && library.toggle({ kind: 'song', value: player.current }) }
		]
	},
	{
		title: t('Navigazione'),
		rows: [
			{ keys: [MOD, 'K'], label: t('Apri la ricerca'), match: (e, m) => m && !e.shiftKey && e.code === 'KeyK', run: focusSearch, typing: true },
			{ keys: mac ? ['Ctrl', SHIFT, 'L'] : [MOD, 'L'], label: t('Vai a Cerca'), match: (e) => (mac ? e.ctrlKey && e.shiftKey && !e.metaKey : e.ctrlKey && !e.shiftKey) && e.code === 'KeyL', run: () => selectTab('search') },
			{ keys: [ALT, SHIFT, 'H'], label: t('Vai alla Home'), match: (e) => altShift(e, 'KeyH'), run: () => selectTab('home') },
			{ keys: [ALT, SHIFT, '0'], label: t('Vai a La tua libreria'), match: (e) => altShift(e, 'Digit0'), run: () => library_('all') },
			{ keys: [ALT, SHIFT, '1'], label: t('Vai alle playlist'), match: (e) => altShift(e, 'Digit1'), run: () => library_('playlist') },
			{ keys: [ALT, SHIFT, '3'], label: t('Vai agli artisti'), match: (e) => altShift(e, 'Digit3'), run: () => library_('artist') },
			{ keys: [ALT, SHIFT, '4'], label: t('Vai agli album'), match: (e) => altShift(e, 'Digit4'), run: () => library_('album') },
			{ keys: [ALT, SHIFT, 'S'], label: t('Vai ai brani che ti piacciono'), match: (e) => altShift(e, 'KeyS'), run: () => go({ name: 'liked' }) },
			{ keys: [ALT, SHIFT, 'Q'], label: t('Vai alla coda'), match: (e) => altShift(e, 'KeyQ'), run: () => layout.panel !== 'queue' && togglePanel('queue') },
			{ keys: [ALT, SHIFT, 'J'], label: t('Vai a In riproduzione'), match: (e) => altShift(e, 'KeyJ'), run: () => player.current && layout.panel !== 'now' && togglePanel('now') },
			{ keys: [MOD, ','], label: t('Vai alle impostazioni'), match: (e, m) => m && e.code === 'Comma', run: () => go({ name: 'settings' }) },
			{ keys: [ALT, SHIFT, 'R'], label: t('Mostra / nascondi In riproduzione'), match: (e) => altShift(e, 'KeyR'), run: () => togglePanel('now') },
			{ keys: [ALT, SHIFT, 'L'], label: t('Mostra / riduci La tua libreria'), match: (e) => altShift(e, 'KeyL'), run: () => ((layout.libWidth = layout.libWidth <= LIB_ICONS ? 300 : LIB_ICONS), saveWidths()) }
		]
	},
	{
		title: t('Altro'),
		rows: [
			{ keys: [MOD, 'F'], label: t('Cerca in questa pagina'), match: (e, m) => m && !e.shiftKey && e.code === 'KeyF', run: find },
			{ keys: [MOD, 'A'], label: t('Seleziona tutti i brani'), match: (e, m) => m && !e.shiftKey && e.code === 'KeyA', run: selectAll },
			{ keys: [ALT, 'J'], label: t('Apri il menu contestuale'), match: (e) => e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyJ', run: contextMenu },
			{ keys: [MOD, '/'], label: t('Scorciatoie da tastiera'), match: (e, m) => m && (e.code === 'Slash' || e.key === '/' || e.key === '?'), run: () => openSheet(ShortcutsSheet, {}), typing: true },
			{ keys: [ALT, SHIFT, 'F6'], label: t('Esci'), match: (e) => altShift(e, 'F6'), run: () => signOut(new Event('keydown')) }
		]
	}
]

/** The keydown of the whole app on the computer; true when a shortcut ran. */
export function shortcut(e: KeyboardEvent): boolean {
	if (!layout.desktop) return false
	const target = e.target as HTMLElement
	const typing = !!target.closest?.('input, textarea, [contenteditable]')
	// space on a focused button presses it; on a slider it moves it
	if (e.code === 'Space' && target.closest?.('button, [role=slider]')) return false
	const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
	for (const group of SHORTCUTS)
		for (const s of group.rows)
			if ((!typing || s.typing) && s.match(e, mod)) {
				e.preventDefault()
				s.run()
				return true
			}
	return false
}
