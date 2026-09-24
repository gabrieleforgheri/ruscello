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
	import Sheets from './components/Sheets.svelte'
	import SideMenu from './components/SideMenu.svelte'
	import Toasts from './components/Toasts.svelte'
	import InstallSheet from './components/InstallSheet.svelte'
	import { statusbar, setThemeColor, BASE } from './lib/statusbar.svelte.ts'

	/* L'impalcatura (MainTabView.swift): le tre pile di pagine, sopra la
	 * sfumatura, il mini player e le schede; sul tablet le schede diventano
	 * una colonna a sinistra. Sopra ancora il player grande, la coda, i menu. */
	library.refresh().catch(() => {})

	let wide = $state(false)
	$effect(() => {
		const mq = matchMedia('(min-width: 768px)')
		wide = mq.matches
		const on = () => (wide = mq.matches)
		mq.addEventListener('change', on)
		return () => mq.removeEventListener('change', on)
	})

	// il colore del testo a tutto schermo e' quello della copertina
	let lyricsTint = $state('#3a3a3a')
	$effect(() => {
		const id = player.current?.coverArt
		tintOf(id).then((c) => c && (lyricsTint = css(c)))
	})

	// la barra di stato prende il colore di quello che c'e' sotto
	$effect(() => setThemeColor(screens.lyrics ? lyricsTint : screens.queue ? BASE : screens.player ? lyricsTint : statusbar.page))

	/* L'invito a installare: su Android l'evento del browser, su iPhone il
	 * foglio coi passi, una volta sola e solo se non e' gia' installata. */
	const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
	let installPrompt: { prompt: () => Promise<unknown> } | undefined
	addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault()
		installPrompt = e as unknown as { prompt: () => Promise<unknown> }
	})
	if (!standalone && !localStorage.getItem('yg-music:invito')) {
		setTimeout(() => {
			localStorage.setItem('yg-music:invito', '1')
			openSheet(InstallSheet, { prompt: installPrompt })
		}, 2500)
	}

	const dock = $derived(player.current ? 'calc(var(--mini-h) + 6px + var(--tab-h) + var(--safe-bottom) + 6px)' : 'calc(var(--tab-h) + var(--safe-bottom) + 6px)')
</script>

<div class="app" class:wide style:--dock-h={wide ? (player.current ? 'calc(var(--mini-h) + 16px + var(--safe-bottom))' : '0px') : dock}>
	{#if wide}<SideNav />{/if}
	<main>
		{#each ['home', 'search', 'library'] as const as tab}
			<Stack {tab} visible={nav.tab === tab} />
		{/each}
		<div class="shade" class:tall={!!player.current}></div>
		<div class="dock">
			<div class="mini-slot"><MiniPlayer /></div>
			{#if !wide}<TabBar />{/if}
		</div>
	</main>

	{#if screens.player}<NowPlaying />{/if}
	{#if screens.queue}<Queue />{/if}
	{#if screens.lyrics}<LyricsFull tint={lyricsTint} />{/if}
	<SideMenu />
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
</style>
