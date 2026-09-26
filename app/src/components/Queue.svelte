<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { popOverlay } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { reorder } from '../lib/reorder.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Equalizer from './Equalizer.svelte'
	import SleepTimer from './SleepTimer.svelte'
	import { togglePanel } from '../lib/layout.svelte.ts'

	/** embedded: nel pannello a destra del computer, invece che sopra il player */
	let { embedded = false }: { embedded?: boolean } = $props()
	const close = () => (embedded ? togglePanel('queue') : popOverlay())

	/* La coda (QueueView.swift), sopra il player: il brano in corso, i "Prossimi
	 * in coda" messi a mano, poi il resto della sorgente. Le righe si
	 * riordinano dalla maniglia e si tolgono col meno; toccarne una la fa
	 * partire. */
	const current = $derived(player.current)
	const upcoming = $derived(player.upcoming)
	const manual = $derived(upcoming.filter((e) => e.manual))
	const rest = $derived(upcoming.filter((e) => !e.manual))
</script>

<div class="queue" class:embedded>
	<div class="bar">
		<button class="icon" onclick={close} aria-label={t('Chiudi')}><Icon name={embedded ? 'close' : 'down'} size={embedded ? 18 : 22} weight={2.4} /></button>
		<h2>{t('Coda')}</h2>
		<span class="icon"></span>
	</div>
	<div class="scroll">
		{#if current}
			<h3>{t('In riproduzione')}</h3>
			<div class="row now">
				<div class="art"><Cover id={current.coverArt} size={120} /></div>
				<div class="text"><p class="title ellipsis">{#if player.playing}<Equalizer />{/if}{current.title}</p><p class="sub ellipsis">{current.artist}</p></div>
			</div>
		{/if}
		<ul use:reorder={{ onmove: (from, to) => player.move(from, to) }}>
			{#if manual.length}
				<li class="section">
					<h3>{t('Prossimi in coda')}</h3>
					<button class="clear" onclick={() => { for (const e of manual) player.remove(e.key) }}>{t('Svuota coda')}</button>
				</li>
			{/if}
			{#each upcoming as e, i (e.key)}
				{#if i === manual.length && rest.length}
					<li class="section"><h3>{t('Prossimi da: {0}', player.context?.title || t('la coda'))}</h3></li>
				{/if}
				<li class="row" data-row>
					<button class="minus" onclick={() => player.remove(e.key)} aria-label={t('Rimuovi {0} dalla coda', e.song.title)}><Icon name="minus" size={14} weight={3} /></button>
					<button class="text jump" onclick={() => player.jump(e.key)}>
						<p class="title ellipsis">{#if e.suggested}<span class="spark" title={t('Consigliato')}><Icon name="sparkle" size={12} /></span>{/if}{e.song.title}</p>
						<p class="sub ellipsis">{e.song.artist}</p>
					</button>
					<span class="handle" aria-label={t('Trascina per riordinare')}><Icon name="drag" size={20} /></span>
				</li>
			{/each}
		</ul>
		{#if !upcoming.length}<p class="empty">{t('Non c’è niente dopo questo brano.')}</p>{/if}
	</div>
	{#if !embedded}
	<div class="foot">
		<button class="t press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle()}><Icon name={player.smart ? 'shuffle-smart' : 'shuffle'} size={22} /><span>{player.smart ? t('Smart Shuffle') : t('Casuale')}</span></button>
		<button class="t press" class:on={player.repeat !== 'off'} onclick={() => player.cycleRepeat()}><Icon name="repeat" size={22} /><span>{player.repeat === 'one' ? t('Ripeti brano') : t('Ripeti')}</span></button>
		<button class="t press" class:on={!!player.sleep} onclick={() => openSheet(SleepTimer, {})}><Icon name="timer" size={22} /><span>{t('Timer')}</span></button>
	</div>
	{/if}
</div>

<style>
	.queue { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; background: var(--base); padding-top: var(--safe-top); animation: up 0.35s var(--ease); }
	@keyframes up { from { transform: translateY(100%); } }
	.embedded { position: relative; inset: auto; z-index: auto; height: 100%; padding-top: 0; animation: none; background: var(--base); border-radius: 8px; overflow: hidden; }
	.embedded .bar h2 { text-align: left; padding-left: 4px; }
	.embedded .bar { flex-direction: row-reverse; }
	.embedded .bar span.icon { display: none; }
	.row:hover { background: rgb(255 255 255 / 0.06); }
	.bar { display: flex; align-items: center; padding: 6px 12px; }
	.bar h2 { flex: 1; text-align: center; font-size: 16px; font-weight: 700; }
	.icon { width: 40px; height: 40px; display: grid; place-items: center; }
	.scroll { flex: 1; overflow-y: auto; padding-bottom: 24px; }
	h3 { font-size: 16px; font-weight: 700; padding: 16px var(--pad) 8px; }
	ul { list-style: none; margin: 0; padding: 0; }
	.section { display: flex; align-items: center; justify-content: space-between; padding-right: var(--pad); }
	.clear { font-size: 13px; font-weight: 700; padding: 6px 12px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.5); }
	.row { display: flex; align-items: center; gap: 12px; padding: 7px var(--pad); background: var(--base); position: relative; }
	.row:global(.lifted) { z-index: 2; background: var(--surface-highlight); box-shadow: 0 6px 20px rgb(0 0 0 / 0.6); }
	.art { width: 48px; flex: none; }
	.text { flex: 1; min-width: 0; text-align: left; }
	.title { font-size: 16px; display: flex; align-items: center; gap: 6px; }
	.now .title { color: var(--accent); }
	.spark { display: inline-flex; color: var(--accent); }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 2px; }
	.minus { width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--text-2); display: grid; place-items: center; flex: none; }
	.handle { color: var(--text-2); padding: 8px; margin: -8px; touch-action: none; cursor: grab; }
	.empty { padding: 24px var(--pad); color: var(--text-2); font-size: 14px; }
	.foot { display: flex; justify-content: space-around; padding: 10px 0 calc(var(--safe-bottom) + 8px); border-top: 1px solid var(--divider); }
	.t { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; color: var(--text-2); }
	.t.on { color: var(--accent); }
</style>
