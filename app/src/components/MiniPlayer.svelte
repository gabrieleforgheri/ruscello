<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { open } from '../lib/screens.svelte.ts'
	import { css, darkened, tintOf } from '../lib/color.ts'
	import { drag } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'

	/* La barra compatta sopra le schede (MiniPlayerBar.swift): tinta della
	 * copertina scurita, AirPlay, salva, play/pausa e il filo dell'avanzamento.
	 * Toccandola o trascinandola in su si apre il player grande. */
	const song = $derived(player.current)
	let tint = $state('#242424')
	$effect(() => {
		const id = song?.coverArt
		tintOf(id).then((c) => id === player.current?.coverArt && (tint = c ? css(darkened(c)) : '#242424'))
	})
	const progress = $derived(player.duration ? Math.min(1, player.time / player.duration) : 0)
	const liked = $derived(song ? library.has(song.id) : false)
	let dy = $state(0)
</script>

{#if song}
	<div
		class="mini"
		style:background={tint}
		style:transform={dy ? `translateY(${dy}px)` : undefined}
		role="button"
		tabindex="0"
		onclick={() => open('player')}
		onkeydown={(e) => e.key === 'Enter' && open('player')}
		use:drag={{ axis: 'y', canStart: (d) => d < 0, move: (d) => (dy = Math.min(0, d) * 0.35), end: (d) => ((dy = 0), d < -40 && open('player')) }}
	>
		<div class="art"><Cover id={song.coverArt} size={120} /></div>
		<div class="text">
			<p class="title ellipsis">{song.title}</p>
			{#if song.artist}<p class="artist ellipsis">{song.artist}</p>{/if}
		</div>
		{#if player.airplay}
			<button class="icon" onclick={(e) => (e.stopPropagation(), player.showAirPlay())} aria-label="AirPlay"><Icon name="airplay" size={18} /></button>
		{/if}
		<button class="icon" class:on={liked} onclick={(e) => (e.stopPropagation(), library.toggle({ kind: 'song', value: song }))} aria-label={liked ? t('Rimuovi dai brani che ti piacciono') : t('Aggiungi ai brani che ti piacciono')}>
			<Icon name={liked ? 'saved-circle' : 'add-circle'} size={22} weight={1.6} />
		</button>
		<button class="icon" onclick={(e) => (e.stopPropagation(), player.toggle())} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}>
			<Icon name={player.playing ? 'pause' : 'play'} size={22} />
		</button>
		<div class="track"><div class="fill" style:transform="scaleX({progress})"></div></div>
	</div>
{/if}

<style>
	.mini { position: relative; display: flex; align-items: center; gap: 10px; height: var(--mini-h); padding: 0 8px; border-radius: 6px; overflow: hidden; transition: background 0.4s, transform 0.2s; touch-action: none; cursor: pointer; }
	.art { width: 40px; flex: none; }
	.text { flex: 1; min-width: 0; }
	.title { font-size: 14px; font-weight: 600; }
	.artist { font-size: 12px; color: rgb(255 255 255 / 0.7); }
	.icon { width: 34px; height: 34px; display: grid; place-items: center; flex: none; }
	.icon.on { color: var(--accent); }
	.track { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgb(255 255 255 / 0.22); }
	.fill { height: 100%; background: #fff; transform-origin: left; }
</style>
