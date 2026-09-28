<script lang="ts">
	import Icon from './Icon.svelte'
	import { t } from '../lib/i18n.ts'
	/* Il bottone verde delle intestazioni di album, playlist e artista. */
	// disabled finche' la lista non e' arrivata: un tocco prima andava perso in silenzio
	let { playing = false, size = 52, disabled = false, onclick }: { playing?: boolean; size?: number; disabled?: boolean; onclick: () => void } = $props()
</script>

<button class="play" style:width="{size}px" style:height="{size}px" {disabled} {onclick} aria-label={playing ? t('Metti in pausa') : t('Riproduci')}>
	<!-- il disegno del triangolo e' gia' spostato a destra quanto serve (il suo
	     baricentro cade al centro): un altro spostamento qui lo decentrava di 3,6 px -->
	<Icon name={playing ? 'pause' : 'play'} size={Math.round(size * 0.42)} />
</button>

<style>
	.play { border-radius: 50%; background: var(--accent-bright); color: var(--base); display: grid; place-items: center; flex: none; }
	.play:disabled { opacity: 0.5; }
</style>
