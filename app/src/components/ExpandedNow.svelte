<script lang="ts">
	import { player, contextRoute } from '../lib/player.svelte.ts'
	import { nowLyrics } from '../lib/lyrics.svelte.ts'
	import { layout } from '../lib/layout.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import LyricsFull from './LyricsFull.svelte'

	/* "In riproduzione" allargato a tutta la finestra, sul computer (il tasto
	 * con le frecce nel pannello a destra, come Spotify): il testo grande se
	 * c'e', altrimenti la copertina. La barra dei comandi resta sotto. Esc o
	 * le frecce verso dentro lo richiudono. */
	let { tint }: { tint: string } = $props()
	const song = $derived(player.current)
	const hasLyrics = $derived(!!nowLyrics.value?.line?.length)
	let full = $state(!!document.fullscreenElement)
	const close = () => {
		if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
		layout.expanded = false
	}
	const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {})
	const openContext = () => {
		const r = contextRoute(player.context)
		if (r) (close(), go(r))
	}
	// senza brano non c'e' niente da allargare
	$effect(() => {
		if (!song) layout.expanded = false
	})
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />
<svelte:document onfullscreenchange={() => (full = !!document.fullscreenElement)} />

{#if song}
	<div class="expanded" style:background={tint}>
		<div class="top">
			<button class="ctx ellipsis" onclick={openContext}>{player.context?.title || song.album}</button>
			<button class="icon" onclick={toggleFull} title={full ? t('Esci da schermo intero') : t('Schermo intero')}><Icon name={full ? 'collapse' : 'fullscreen'} size={18} /></button>
			<button class="icon" onclick={close} title={t('Riduci')}><Icon name="collapse" size={18} /></button>
		</div>
		{#if hasLyrics}
			<div class="lyrics"><LyricsFull {tint} embedded big /></div>
		{:else}
			<div class="cover-view">
				<div class="art"><Cover id={song.coverArt} size={600} radius="8px" /></div>
				<div class="what">
					<p class="title">{song.title}</p>
					<p class="artist">{song.artist}</p>
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.expanded { position: fixed; top: 0; left: 0; right: 0; bottom: var(--bar-h, 72px); z-index: 40; display: flex; flex-direction: column; border-radius: 0 0 8px 8px; overflow: hidden; animation: grow 0.25s var(--ease); }
	@keyframes grow { from { opacity: 0; transform: scale(0.98); } }
	.expanded::before { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(0 0 0 / 0.35), transparent 30%); pointer-events: none; }
	.top { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 16px 24px 0; }
	.ctx { flex: 1; min-width: 0; text-align: left; font-size: 16px; font-weight: 700; }
	.ctx:hover { text-decoration: underline; }
	.icon { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%; color: rgb(255 255 255 / 0.8); flex: none; }
	.icon:hover { color: #fff; background: rgb(255 255 255 / 0.12); }
	.lyrics { position: relative; flex: 1; min-height: 0; }
	.cover-view { position: relative; flex: 1; min-height: 0; display: flex; align-items: flex-end; gap: 32px; padding: 32px 48px 48px; }
	.art { height: min(100%, 520px); aspect-ratio: 1; box-shadow: 0 16px 48px rgb(0 0 0 / 0.5); }
	.what { min-width: 0; padding-bottom: 8px; }
	.title { font-size: clamp(32px, 5vw, 72px); font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; }
	.artist { margin-top: 8px; font-size: 20px; color: rgb(255 255 255 / 0.75); }
</style>
