<script lang="ts">
	import { coverUrl } from '../lib/subsonic.ts'
	import Icon, { type IconName } from './Icon.svelte'

	/* Copertina quadrata (o tonda per gli artisti), con il segnaposto grigio
	 * finche' non arriva o se manca. Le immagini vengono da /rest col cookie. */
	let {
		id,
		src,
		size = 300,
		round = false,
		radius = 'var(--art-r)',
		alt = '',
		placeholder = 'note',
		eager = false,
		band
	}: { id?: string; src?: string; size?: number; round?: boolean; radius?: string; alt?: string; placeholder?: IconName; eager?: boolean; band?: { text: string; color: string } } = $props()
	let failed = $state(false)
	let loaded = $state(false)
	// tre misure sole: le stesse che l'offline si porta sul telefono
	const url = $derived(src || coverUrl(id, size <= 120 ? 120 : size <= 300 ? 300 : 600))
</script>

<div class="cover" style:border-radius={round ? '50%' : radius}>
	{#if !loaded || failed || !url}
		<span class="ph"><Icon name={placeholder} size={24} /></span>
	{/if}
	{#if url && !failed}
		<img src={url} {alt} loading={eager ? 'eager' : 'lazy'} decoding="async" class:on={loaded} onload={() => (loaded = true)} onerror={() => (failed = true)} />
	{/if}
	<!-- i mix, come quelli di Spotify: il logo in alto e una fascia col nome -->
	{#if band}
		<img class="mlogo" src="/brand/logo.png" alt="" />
		<span class="band" style:--band={band.color}>{band.text}</span>
	{/if}
</div>

<style>
	.cover { position: relative; aspect-ratio: 1; width: 100%; background: var(--placeholder); overflow: hidden; }
	.ph { position: absolute; inset: 0; display: grid; place-items: center; color: var(--text-3); }
	.ph :global(svg) { width: 34%; height: 34%; max-width: 48px; max-height: 48px; }
	img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.2s; }
	img.on { opacity: 1; }
	.cover:has(.band) { container-type: inline-size; }
	.mlogo { inset: 6% auto auto 6%; width: 9%; height: auto; opacity: 0.5; filter: saturate(0.4); }
	.band { position: absolute; left: 0; right: 0; bottom: 9%; padding: 3% 6%; background: color-mix(in srgb, var(--band) 88%, transparent); color: #000; font-weight: 800; font-size: 9cqw; line-height: 1.1; letter-spacing: -0.02em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
