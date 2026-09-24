<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'

	// Come MiniPlayerBar.swift: copertina, titolo e artista, AirPlay,
	// play/pausa, e il filo dell'avanzamento sul bordo in basso.
	const progress = $derived(player.duration ? Math.min(1, player.time / player.duration) : 0)
</script>

{#if player.current}
	{@const song = player.current}
	<div class="mini">
		<div class="art"><Cover id={song.coverArt} size={120} /></div>
		<div class="text">
			<p class="title ellipsis">{song.title}</p>
			{#if song.artist}<p class="artist ellipsis">{song.artist}</p>{/if}
		</div>
		{#if player.airplay}
			<button class="icon" onclick={() => player.showAirPlay()} aria-label="AirPlay"><Icon name="airplay" size={18} /></button>
		{/if}
		<button class="icon" onclick={() => player.toggle()} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}>
			<Icon name={player.playing ? 'pause' : 'play'} size={22} />
		</button>
		<div class="track"><div class="fill" style:transform="scaleX({progress})"></div></div>
	</div>
{/if}

<style>
	.mini {
		position: relative;
		display: flex;
		align-items: center;
		gap: 10px;
		height: var(--mini-h);
		padding: 0 8px;
		border-radius: 6px;
		background: var(--surface-highlight);
		overflow: hidden;
	}
	.art { width: 40px; flex: none; }
	.text { flex: 1; min-width: 0; }
	.title { font-size: 14px; font-weight: 600; }
	.artist { font-size: 12px; color: rgb(255 255 255 / 0.7); }
	.icon { width: 36px; height: 36px; display: grid; place-items: center; flex: none; }
	.track { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgb(255 255 255 / 0.22); }
	.fill { height: 100%; background: #fff; transform-origin: left; }
</style>
