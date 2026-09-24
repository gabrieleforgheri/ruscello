<script lang="ts">
	import Icon from './Icon.svelte'
	import { t } from '../lib/i18n.ts'
	/* Il bottone verde delle intestazioni di album, playlist e artista. */
	let { playing = false, size = 52, onclick }: { playing?: boolean; size?: number; onclick: () => void } = $props()
</script>

<button class="play press" style:width="{size}px" style:height="{size}px" {onclick} aria-label={playing ? t('Metti in pausa') : t('Riproduci')}>
	<!-- il triangolo e' otticamente piu' a destra: si compensa -->
	<span style:transform={playing ? '' : `translateX(${size * 0.03}px)`}><Icon name={playing ? 'pause' : 'play'} size={Math.round(size * 0.42)} /></span>
</button>

<style>
	.play { border-radius: 50%; background: var(--accent-bright); color: var(--base); display: grid; place-items: center; flex: none; }
</style>
