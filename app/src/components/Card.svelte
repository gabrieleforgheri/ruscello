<script lang="ts">
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import { t } from '../lib/i18n.ts'
	import type { IconName } from './Icon.svelte'
	/* La card quadrata delle file della Home (ShelfCard.swift); tonda per gli artisti. */
	let {
		cover,
		src,
		title,
		subtitle,
		round = false,
		size = 'var(--shelf-card)',
		placeholder,
		onclick,
		onmenu,
		onplay,
		band
	}: { cover?: string; src?: string; title: string; subtitle?: string; round?: boolean; size?: string; placeholder?: IconName; onclick: () => void; onmenu?: (e?: MouseEvent) => void; onplay?: () => void; band?: { text: string; color: string } } = $props()

	// una pressione lunga apre il menu, come il menu contestuale di iOS
	let timer: ReturnType<typeof setTimeout> | undefined
	let long = false
	const down = () => {
		long = false
		if (onmenu) timer = setTimeout(() => ((long = true), onmenu()), 500)
	}
	const up = () => clearTimeout(timer)
</script>

<button
	class="card press-soft"
	class:round
	style:width={size}
	onclick={() => !long && onclick()}
	onpointerdown={down}
	onpointerup={up}
	onpointerleave={up}
	onpointercancel={up}
	oncontextmenu={(e) => onmenu && (e.preventDefault(), onmenu(e))}
>
	<div class="art">
		<Cover id={cover} {src} {round} {band} placeholder={placeholder ?? (round ? 'artist' : 'note')} />
		<!-- sul computer, al passaggio del mouse: parte subito, senza aprire la pagina -->
		{#if onplay}<span class="hplay" role="button" tabindex="-1" aria-label={t('Riproduci')} onclick={(e) => (e.stopPropagation(), onplay())} onkeydown={() => {}}><Icon name="play" size={20} /></span>{/if}
	</div>
	<p class="title">{title}</p>
	{#if subtitle}<p class="sub ellipsis">{subtitle}</p>{/if}
</button>

<style>
	.card { flex: none; text-align: left; display: flex; flex-direction: column; }
	.hplay { display: none; }
	:global(html.desktop) .card { padding: 12px; margin: -12px; border-radius: 8px; transition: background 0.2s; }
	:global(html.desktop) .card:hover { background: rgb(255 255 255 / 0.07); }
	:global(html.desktop) .hplay { display: grid; place-items: center; position: absolute; right: 8px; bottom: 8px; width: 46px; height: 46px; border-radius: 50%; background: var(--accent-bright); color: #000; box-shadow: 0 8px 16px rgb(0 0 0 / 0.35); opacity: 0; transform: translateY(8px); transition: opacity 0.2s, transform 0.2s; }
	:global(html.desktop) .card:hover .hplay { opacity: 1; transform: none; }
	.hplay:hover { transform: scale(1.05) !important; }
	.art { position: relative; width: 100%; box-shadow: 0 3px 12px rgb(0 0 0 / 0.4); border-radius: var(--art-r); }
	.round .art { border-radius: 50%; }
	.title { margin-top: 8px; font-size: 14px; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.round { align-items: center; text-align: center; }
	.round .title { -webkit-line-clamp: 1; line-clamp: 1; }
	.sub { margin-top: 2px; font-size: 13px; color: var(--text-2); max-width: 100%; }
</style>
