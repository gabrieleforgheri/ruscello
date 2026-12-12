<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { go, popOverlay } from '../lib/router.svelte.ts'
	import { jam } from '../lib/jam.svelte.ts'
	import JamPanel from './JamPanel.svelte'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { reorder } from '../lib/reorder.ts'
	import { drag, settled, shifting } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Equalizer from './Equalizer.svelte'
	import SleepTimer from './SleepTimer.svelte'
	import { layout, togglePanel } from '../lib/layout.svelte.ts'
	import { thisDevice } from '../lib/connect.svelte.ts'
	import type { Song } from '../lib/subsonic.ts'
	import { openSongMenu } from '../lib/menus.ts'

	/** embedded: nel pannello a destra del computer, invece che sopra il player */
	let { embedded = false }: { embedded?: boolean } = $props()
	const close = () => (embedded ? togglePanel('queue') : popOverlay())

	/* La coda, come quella di Spotify: in cima da dove suona e su quale
	 * dispositivo, il brano in corso con play/pausa, poi i "Prossimi in coda"
	 * messi a mano e il resto della sorgente. Le righe si riordinano dalla
	 * maniglia e si tolgono scorrendole a sinistra (sul computer con la x);
	 * toccarne una la fa partire. I consigli dello Smart Shuffle hanno il
	 * quadratino verde prima dell'artista. */
	const current = $derived(player.current)
	const upcoming = $derived(player.upcoming)
	const manual = $derived(upcoming.filter((e) => e.manual))
	// like Spotify: the cleared songs can come back, in their order, right after the current one
	function clearQueue() {
		const gone = manual.map((e) => e.song)
		for (const e of manual) player.remove(e.key)
		toast(t('Coda svuotata'), { label: t('Annulla|undo'), run: () => player.enqueue(gone, 'next') })
	}
	const rest = $derived(upcoming.filter((e) => !e.manual && !e.auto))
	const firstAuto = $derived(upcoming.findIndex((e) => e.auto))
	const device = $derived(player.remote ?? thisDevice)

	const THRESHOLD = 72
	let dx = $state<Record<number, number>>({})
	const swipe = (key: number) => ({
		axis: 'x' as const,
		// la maniglia e' del riordino, il bordo sinistro del gesto indietro
		canStart: (d: number, x: number, _y: number, target: Element) => d < 0 && x > 28 && !target.closest('.handle') && !layout.desktop,
		move: (d: number) => (dx[key] = Math.min(0, d)),
		end: (d: number, v: number) => {
			if (d <= -THRESHOLD || v < -0.8) player.remove(key)
			dx[key] = 0
		}
	})
</script>

{#snippet sub(song: Song, suggested?: boolean)}
	<p class="sub ellipsis">
		{#if suggested}<span class="smart-badge" title={t('Consigliato')}><Icon name="sparkle" size={9} /></span>{/if}
		{#if song.explicitStatus === 'explicit'}<span class="e">E</span>{/if}
		{#if song.jamBy}<span class="by" title={t('Aggiunto da {0}', song.jamBy.name)}>{#if song.jamBy.avatar}<img src={song.jamBy.avatar} alt="" />{:else}<i>{song.jamBy.name.slice(0, 1).toUpperCase()}</i>{/if}</span>{/if}
		{song.artist}
	</p>
{/snippet}

<div class="queue" class:embedded>
	<div class="bar">
		<button class="icon" onclick={close} aria-label={t('Chiudi')}><Icon name={embedded ? 'close' : 'down'} size={embedded ? 18 : 22} weight={2.4} /></button>
	</div>
	{#if jam.view}<JamPanel />{:else}
	<header>
		<h2>{t('Coda')}</h2>
		<p class="from ellipsis">
			{#if player.context?.title}{t('In riproduzione')} <b>{player.context.title}</b> • {/if}
			<span class="dev"><Icon name={device.kind === 'phone' ? 'phone' : device.kind === 'tablet' ? 'tablet' : 'laptop'} size={15} weight={1.8} />{device.name}</span>
		</p>
	</header>
	{/if}
	<div class="scroll">
		{#if jam.view}
			<!-- like Spotify's Jam: "Now playing" with "Add songs", which opens search -->
			<div class="section"><h3>{t('In riproduzione|jam')}</h3><button class="add press" onclick={() => (embedded ? null : popOverlay(), go({ name: 'search' }))}><Icon name="plus" size={14} weight={2.6} />{t('Aggiungi brani')}</button></div>
		{/if}
		{#if current}
			<div class="row now" role="presentation" oncontextmenu={(ev) => (ev.preventDefault(), openSongMenu(ev, current))}>
				<div class="art"><Cover id={current.coverArt} size={120} /></div>
				<div class="text">
					<p class="title ellipsis">{#if player.playing}<Equalizer />{/if}{current.title}</p>
					{@render sub(current, player.suggested)}
				</div>
				<button class="pp press" onclick={() => player.toggle()} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}><Icon name={player.playing ? 'pause' : 'play'} size={18} /></button>
			</div>
		{/if}
		<ul use:reorder={{ onmove: (from, to) => player.move(from, to) }}>
			{#if manual.length}
				<li class="section">
					<h3>{t('Prossimi in coda')}</h3>
					<button class="clear" onclick={() => { if (shifting()) clearQueue() }}>{t('Svuota coda')}</button>
				</li>
			{/if}
			{#each upcoming as e, i (e.key)}
				{#if (manual.length || jam.view) && i === manual.length && rest.length}
					<li class="section"><h3>{t('Prossimi da: {0}', player.context?.title || t('la coda'))}</h3></li>
				{/if}
				{#if i === firstAuto}
					<li class="section"><h3>{t('Riproduzione automatica')}<small>{t('Brani simili a quelli che hai ascoltato')}</small></h3></li>
				{/if}
				<li class="swipe" data-row>
					{#if (dx[e.key] ?? 0) < -4}<span class="hint" style:opacity={Math.min(1, -(dx[e.key] ?? 0) / THRESHOLD)}><Icon name="close" size={20} weight={2.4} /></span>{/if}
					<div class="row" role="presentation" style:transform={dx[e.key] ? `translateX(${dx[e.key]}px)` : undefined} use:drag={swipe(e.key)} oncontextmenu={(ev) => (ev.preventDefault(), openSongMenu(ev, e.song, { onremoveQueue: () => player.remove(e.key) }))}>
						<button class="jump" onclick={() => settled() && player.jump(e.key)}>
							<span class="art"><Cover id={e.song.coverArt} size={120} /></span>
							<span class="text">
								<p class="title ellipsis">{e.song.title}</p>
								{@render sub(e.song, e.suggested)}
							</span>
						</button>
						{#if layout.desktop}<button class="rm" onclick={() => shifting() && player.remove(e.key)} title={t('Rimuovi {0} dalla coda', e.song.title)}><Icon name="close" size={16} weight={2.2} /></button>{/if}
						<span class="handle" aria-label={t('Trascina per riordinare')}><Icon name="drag" size={22} /></span>
					</div>
				</li>
			{/each}
		</ul>
		{#if !upcoming.length}<p class="empty">{t('Non c’è niente dopo questo brano.')}</p>{/if}
	</div>
	{#if !embedded}
	<div class="foot">
		<button class="t press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle()}><Icon name={player.smart ? 'shuffle-smart' : 'shuffle'} size={24} /><span>{player.smart ? t('Smart') : t('Casuale')}</span></button>
		<button class="t press" class:on={player.repeat !== 'off'} onclick={() => player.cycleRepeat()}><Icon name="repeat" size={24} /><span>{player.repeat === 'one' ? t('Ripeti brano') : t('Ripeti')}</span></button>
		<button class="t press" class:on={!!player.sleep} onclick={() => openSheet(SleepTimer, {})}><Icon name="timer" size={24} /><span>{t('Timer')}</span></button>
	</div>
	{/if}
</div>

<style>
	.by { display: inline-flex; vertical-align: -3px; margin-right: 5px; }
	.by img, .by i { width: 16px; height: 16px; border-radius: 50%; object-fit: cover; background: var(--accent); color: #000; font-weight: 700; font-size: 9px; line-height: 16px; font-style: normal; text-align: center; }
	.queue { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; background: var(--base); padding-top: var(--safe-top); animation: up 0.35s var(--ease); }
	@keyframes up { from { transform: translateY(100%); } }
	.embedded { position: relative; inset: auto; z-index: auto; height: 100%; padding-top: 0; animation: none; background: var(--base); border-radius: 8px; overflow: hidden; }
	.embedded .bar { justify-content: flex-end; }
	.bar { display: flex; align-items: center; padding: 6px 12px 0; }
	.icon { width: 40px; height: 40px; display: grid; place-items: center; }
	header { padding: 0 var(--pad) 12px; }
	h2 { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
	.embedded h2 { font-size: 20px; }
	.from { margin-top: 4px; font-size: 15px; color: var(--text-2); }
	.from b { color: var(--text); font-weight: 600; }
	.dev { color: var(--accent); display: inline-flex; align-items: center; gap: 5px; vertical-align: -3px; }
	.scroll { flex: 1; overflow-y: auto; padding-bottom: 24px; }
	h3 { font-size: 16px; font-weight: 700; padding: 16px var(--pad) 8px; }
	h3 small { display: block; font-size: 13px; font-weight: 400; color: var(--text-2); margin-top: 2px; }
	ul { list-style: none; margin: 0; padding: 0; }
	.section { display: flex; align-items: center; justify-content: space-between; padding-right: var(--pad); }
	.add { display: flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px; background: var(--accent); color: #000; font-size: 13px; font-weight: 700; }
	.clear { font-size: 13px; font-weight: 700; padding: 6px 12px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.5); }
	.swipe { position: relative; overflow: hidden; }
	.hint { position: absolute; right: 20px; top: 50%; transform: translateY(-50%); color: var(--text); }
	.row { display: flex; align-items: center; gap: 14px; padding: 8px var(--pad); background: var(--base); position: relative; touch-action: pan-y; }
	.swipe:global(.lifted) { z-index: 2; }
	.swipe:global(.lifted) .row { background: var(--surface-highlight); box-shadow: 0 6px 20px rgb(0 0 0 / 0.6); }
	.row:hover { background: rgb(255 255 255 / 0.06); }
	.jump { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; text-align: left; }
	.art { width: 56px; flex: none; }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.title { font-size: 17px; display: flex; align-items: center; gap: 6px; }
	.now .title { color: var(--accent); }
	.sub { font-size: 14px; color: var(--text-2); margin-top: 3px; display: flex; align-items: center; gap: 6px; }
	.sub .smart-badge { margin-right: 0; }
	.e { flex: none; font-size: 9px; font-weight: 700; line-height: 1; padding: 2px 4px; border-radius: 2px; background: var(--text-2); color: var(--base); }
	.pp { flex: none; width: 40px; height: 40px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; }
	.rm { flex: none; color: var(--text-2); opacity: 0; padding: 6px; }
	.row:hover .rm { opacity: 1; }
	.handle { color: var(--text-2); padding: 8px; margin: -8px; touch-action: none; cursor: grab; }
	.empty { padding: 24px var(--pad); color: var(--text-2); font-size: 14px; }
	.foot { display: flex; gap: 12px; padding: 10px var(--pad) calc(var(--safe-bottom) + 10px); }
	.t { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 0 10px; border-radius: 8px; background: var(--surface-highlight); font-size: 13px; font-weight: 600; color: var(--text); }
	.t.on { color: var(--accent); }
</style>
