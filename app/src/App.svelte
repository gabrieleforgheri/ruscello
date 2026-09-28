<script lang="ts">
	import { nav } from './lib/router.svelte.ts'
	import { player } from './lib/player.svelte.ts'
	import { library } from './lib/library.svelte.ts'
	import { screens } from './lib/screens.svelte.ts'
	import { openSheet } from './lib/sheet.svelte.ts'
	import { css, tintOf } from './lib/color.ts'
	import Stack from './components/Stack.svelte'
	import TabBar from './components/TabBar.svelte'
	import SideNav from './components/SideNav.svelte'
	import MiniPlayer from './components/MiniPlayer.svelte'
	import NowPlaying from './components/NowPlaying.svelte'
	import Queue from './components/Queue.svelte'
	import LyricsFull from './components/LyricsFull.svelte'
	import ExpandedNow from './components/ExpandedNow.svelte'
	import Sheets from './components/Sheets.svelte'
	import SideMenu from './components/SideMenu.svelte'
	import Toasts from './components/Toasts.svelte'
	import InstallSheet from './components/InstallSheet.svelte'
	import { statusbar, setThemeColor, BASE } from './lib/statusbar.svelte.ts'
	import { layout, saveWidths, LIB_ICONS, LIB_SNAP, LIB_MIN, LIB_MAX, PANEL_MIN, PANEL_MAX, MAIN_MIN } from './lib/layout.svelte.ts'
	import Resizer from './components/Resizer.svelte'
	import { tick } from 'svelte'
	import { popOverlay } from './lib/router.svelte.ts'
	import PlayerBar from './components/PlayerBar.svelte'
	import DesktopTop from './components/DesktopTop.svelte'
	import NowPanel from './components/NowPanel.svelte'
	import Library from './pages/Library.svelte'
	import { install, promptInstall } from './lib/install.svelte.ts'
	import './lib/recents.svelte.ts'
	import ContextMenu from './components/ContextMenu.svelte'

	/* L'impalcatura (MainTabView.swift): le tre pile di pagine, sopra la
	 * sfumatura, il mini player e le schede; sul tablet le schede diventano
	 * una colonna a sinistra; sul computer, come Spotify desktop, la barra in
	 * alto, la libreria a sinistra, il pannello a destra e i comandi in basso.
	 * Sopra ancora il player grande, la coda, i menu. */
	library.refresh().catch(() => {})
	// un "mi piace" dato dal computer si vede anche sul telefono, tornando all'app
	document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && library.refresh().catch(() => {}))

	const wide = $derived(layout.wide)
	const desktop = $derived(layout.desktop)
	// il pannello "in riproduzione" c'e' solo se qualcosa suona
	const panel = $derived(layout.panel === 'now' && !player.current ? null : layout.panel)
	let libScroll = $state(0)

	/* Side panels resized from their inner edge, like Spotify desktop; the
	 * middle keeps at least MAIN_MIN. 16 = the page padding, 16 = the two gaps. */
	let innerWidth = $state(window.innerWidth)
	let libEl = $state<HTMLElement>()
	const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
	const compact = $derived(layout.libWidth <= LIB_ICONS)
	const panelW = $derived(panel ? clamp(layout.panelWidth, PANEL_MIN, Math.min(PANEL_MAX, innerWidth - 32 - MAIN_MIN - (compact ? LIB_ICONS : LIB_MIN))) : 0)
	const libMax = $derived(Math.min(LIB_MAX, innerWidth - 32 - MAIN_MIN - panelW))
	const libW = $derived(compact ? LIB_ICONS : clamp(layout.libWidth, LIB_MIN, libMax))
	let w0 = 0
	const libResize = {
		onstart: () => (w0 = libW),
		onmove: (dx: number) => {
			const w = w0 + dx
			layout.libWidth = w < LIB_SNAP ? LIB_ICONS : clamp(w, LIB_MIN, libMax)
		},
		onend: saveWidths,
		// Excel-style: the narrowest width where every name and its cover fit
		onfit: async () => {
			if (compact) {
				layout.libWidth = LIB_MAX
				await tick()
			}
			const el = libEl
			if (!el) return
			// a Range measures the whole text, fractions included (scrollWidth rounds down and cuts the last letter)
			let text = 0
			const range = document.createRange()
			for (const n of el.querySelectorAll<HTMLElement>('.item .name, .item .sub')) {
				range.selectNodeContents(n)
				text = Math.max(text, range.getBoundingClientRect().width)
			}
			// row: 8 + 8 list padding, 8 + 8 item padding, 48 cover, 12 gap; plus a visible scrollbar
			layout.libWidth = clamp(Math.ceil(text) + 1 + 92 + (el.offsetWidth - el.clientWidth), LIB_MIN, libMax)
			saveWidths()
		}
	}
	const panelResize = {
		onstart: () => (w0 = panelW),
		onmove: (dx: number) => (layout.panelWidth = clamp(w0 - dx, PANEL_MIN, Math.min(PANEL_MAX, innerWidth - 32 - MAIN_MIN - libW))),
		onend: saveWidths,
		onfit: () => {
			layout.panelWidth = PANEL_MIN
			saveWidths()
		}
	}

	/* Sul computer, da tastiera come Spotify: spazio play/pausa, Cmd/Ctrl +
	 * frecce brano dopo e prima, Esc chiude menu e schermate. Non mentre si
	 * scrive in un campo. */
	function keys(e: KeyboardEvent) {
		const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
		if (e.key === 'Escape') return popOverlay()
		if (typing) return
		if (e.key === ' ' && !(e.target as HTMLElement).closest('button, [role=slider]')) {
			e.preventDefault()
			player.toggle()
		} else if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowRight') {
			e.preventDefault()
			player.next()
		} else if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowLeft') {
			e.preventDefault()
			player.previous()
		}
	}

	// il colore del testo a tutto schermo e' quello della copertina
	let lyricsTint = $state('#3a3a3a')
	$effect(() => {
		const id = player.current?.coverArt
		tintOf(id).then((c) => c && (lyricsTint = css(c)))
	})

	// la barra di stato prende il colore di quello che c'e' sotto
	$effect(() => setThemeColor(screens.lyrics ? lyricsTint : screens.queue ? BASE : screens.player ? lyricsTint : statusbar.page))
	// nella scheda del browser il brano che suona, come Spotify; in pausa il nome dell'app.
	// (in copia di un altro dispositivo, Connect, player.playing segue quello che suona)
	$effect(() => {
		document.title = player.playing && player.current ? `${player.current.title} • ${player.current.artist}` : 'yG Music'
	})

	/* L'invito a installare: su Android l'evento del browser, su iPhone il
	 * foglio coi passi, una volta sola e solo se non e' gia' installata. */
	const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
	if (!standalone && !localStorage.getItem('yg-music:invito')) {
		setTimeout(() => {
			localStorage.setItem('yg-music:invito', '1')
			openSheet(InstallSheet, { prompt: install.prompt && { prompt: promptInstall } })
		}, 2500)
	}

	const dock = $derived(player.current ? 'calc(var(--mini-h) + 6px + var(--tab-h) + var(--safe-bottom) + 6px)' : 'calc(var(--tab-h) + var(--safe-bottom) + 6px)')
</script>

<svelte:window onkeydown={keys} bind:innerWidth />

<div class="app" class:wide class:desktop style:--bar-h={desktop && player.remote ? '96px' : undefined} style:--dock-h={desktop ? '0px' : wide ? (player.current ? 'calc(var(--mini-h) + 16px + var(--safe-bottom))' : '0px') : dock}>
	{#if desktop}
		<DesktopTop />
		<aside class="lib-side" bind:this={libEl} style:width="{libW}px" onscroll={(e) => (libScroll = e.currentTarget.scrollTop)}><Library scrollY={libScroll} side {compact} /></aside>
		<div class="grip-lib"><Resizer {...libResize} /></div>
	{:else if wide}<SideNav />{/if}
	<main>
		{#each ['home', 'search', 'library'] as const as tab}
			<Stack {tab} visible={nav.tab === tab} />
		{/each}
		{#if !desktop}
			<div class="shade" class:tall={!!player.current}></div>
			<div class="dock">
				<div class="mini-slot"><MiniPlayer /></div>
				{#if !wide}<TabBar />{/if}
			</div>
		{/if}
	</main>
	{#if desktop && panel}
		<div class="grip-panel"><Resizer {...panelResize} /></div>
		<aside class="panel" style:width="{panelW}px">
			{#if panel === 'now'}<NowPanel tint={lyricsTint} />{:else if panel === 'queue'}<Queue embedded />{:else}<LyricsFull tint={lyricsTint} embedded />{/if}
		</aside>
	{/if}
	{#if desktop}<div class="player-bar"><PlayerBar /></div>{/if}
	{#if desktop && layout.expanded}<ExpandedNow tint={lyricsTint} />{/if}

	{#if screens.player}<NowPlaying />{/if}
	{#if screens.queue}<Queue />{/if}
	{#if screens.lyrics}<LyricsFull tint={lyricsTint} />{/if}
	<SideMenu />
	<ContextMenu />
	<Sheets />
	<Toasts />
</div>

<style>
	.app { position: fixed; inset: 0; display: flex; }
	main { position: relative; flex: 1; min-width: 0; container-type: inline-size; }
	/* la sfumatura sotto il mini player: sopra trasparente, sotto piena */
	.shade { position: absolute; left: 0; right: 0; bottom: 0; height: calc(130px + var(--safe-bottom)); background: linear-gradient(rgb(18 18 18 / 0), rgb(18 18 18 / 0.92) 32%, var(--base) 50%); pointer-events: none; z-index: 10; }
	.shade.tall { height: calc(210px + var(--safe-bottom)); }
	.dock { position: absolute; left: 0; right: 0; bottom: 0; padding-bottom: var(--safe-bottom); z-index: 11; }
	.mini-slot { padding: 0 8px 6px; }
	.wide .shade { height: calc(96px + var(--safe-bottom)); }
	.wide .mini-slot { padding: 0 16px 16px; }
	.wide .mini-slot :global(.mini) { max-width: 900px; margin: 0 auto; }
	/* computer: pannelli arrotondati su fondo nero, come Spotify desktop, e la
	   barra dei comandi sotto a tutta larghezza */
	.desktop { bottom: var(--bar-h); display: grid; grid-template: 'top top top' 64px 'lib main panel' minmax(0, 1fr) / auto minmax(0, 1fr) auto; column-gap: 8px; padding: 0 8px 8px; background: #000; }
	.desktop :global(.topbar) { grid-area: top; }
	.lib-side { grid-area: lib; overflow-y: auto; border-radius: 8px; background: var(--base); }
	.desktop main { grid-area: main; border-radius: 8px; overflow: hidden; background: var(--base); }
	.panel { grid-area: panel; min-width: 0; }
	/* the handles sit in the 8px gaps, over the panels' edges */
	.grip-lib, .grip-panel { display: flex; }
	.grip-lib { grid-area: lib; justify-self: end; margin-right: -10px; }
	.grip-panel { grid-area: panel; justify-self: start; margin-left: -10px; }
	.player-bar { position: fixed; left: 0; right: 0; bottom: 0; height: var(--bar-h); z-index: 20; }
</style>
