<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { coverUrl } from '../lib/subsonic.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* Il mini player in una finestra sempre in primo piano (Document
	 * Picture-in-Picture, solo Chrome ed Edge), come il "Miniplayer" di
	 * Spotify desktop: la copertina, il brano e i comandi. Vive nel contesto
	 * della pagina, quindi segue il player senza messaggi. */
	const song = $derived(player.current)
	const ratio = $derived(player.duration ? Math.min(1, player.time / player.duration) : 0)
</script>

<div class="mini" style:background-image={song?.coverArt ? `url("${coverUrl(song.coverArt, 600)}")` : undefined}>
	<div class="shade">
		<div class="what">
			<p class="title">{song?.title ?? ''}</p>
			<p class="artist">{song?.artist ?? ''}</p>
		</div>
		<div class="buttons">
			<button onclick={() => player.previous()} title={t('Precedente')}><Icon name="previous" size={22} /></button>
			<button class="play" onclick={() => player.toggle()} title={player.playing ? t('Metti in pausa') : t('Riproduci')}><Icon name={player.playing ? 'pause' : 'play'} size={20} /></button>
			<button onclick={() => player.next()} title={t('Successivo')}><Icon name="next" size={22} /></button>
		</div>
		<div class="track"><div class="fill" style:width="{ratio * 100}%"></div></div>
	</div>
</div>

<style>
	.mini { position: fixed; inset: 0; background: #282828 center / cover; color: #fff; font-family: 'Plus Jakarta Sans', system-ui, sans-serif; }
	.shade { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 10px; padding: 16px; background: linear-gradient(rgb(0 0 0 / 0) 35%, rgb(0 0 0 / 0.85)); }
	.what { min-width: 0; }
	.title { margin: 0; font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.artist { margin: 2px 0 0; font-size: 13px; color: rgb(255 255 255 / 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.buttons { display: flex; justify-content: center; align-items: center; gap: 24px; }
	button { background: none; border: 0; color: #fff; cursor: pointer; padding: 0; display: grid; place-items: center; }
	.play { width: 44px; height: 44px; border-radius: 50%; background: #fff; color: #000; }
	.track { height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.3); overflow: hidden; }
	.fill { height: 100%; background: #fff; }
</style>
