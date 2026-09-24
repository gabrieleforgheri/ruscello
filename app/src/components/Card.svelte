<script lang="ts">
	import Cover from './Cover.svelte'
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
		onmenu
	}: { cover?: string; src?: string; title: string; subtitle?: string; round?: boolean; size?: string; placeholder?: IconName; onclick: () => void; onmenu?: () => void } = $props()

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
	oncontextmenu={(e) => onmenu && (e.preventDefault(), onmenu())}
>
	<div class="art"><Cover id={cover} {src} {round} placeholder={placeholder ?? (round ? 'artist' : 'note')} /></div>
	<p class="title">{title}</p>
	{#if subtitle}<p class="sub ellipsis">{subtitle}</p>{/if}
</button>

<style>
	.card { flex: none; text-align: left; display: flex; flex-direction: column; }
	.art { width: 100%; box-shadow: 0 3px 12px rgb(0 0 0 / 0.4); border-radius: var(--art-r); }
	.round .art { border-radius: 50%; }
	.title { margin-top: 8px; font-size: 14px; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.round { align-items: center; text-align: center; }
	.round .title { -webkit-line-clamp: 1; line-clamp: 1; }
	.sub { margin-top: 2px; font-size: 13px; color: var(--text-2); max-width: 100%; }
</style>
