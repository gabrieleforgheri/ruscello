<script lang="ts">
	import { getContext, type Snippet } from 'svelte'
	import Cover from './Cover.svelte'
	/* La testata di album e playlist (AlbumView.swift): la tinta della
	 * copertina sfuma dall'alto nel fondo; la copertina rimpicciolisce e
	 * svanisce mentre si scorre. */
	/* Sul computer copertina a sinistra e titolo grande accanto (children),
	 * come Spotify desktop; sul telefono il titolo va sotto. */
	/* On desktop the title shrinks with the middle panel's width and its own
	 * length (`title`), at most two lines, like Spotify. */
	let { cover, src, tint, scrollY, placeholder = 'note', band, title = '', children, oncontextmenu }: { cover?: string; src?: string; tint: string; scrollY: number; placeholder?: 'note' | 'playlist'; band?: { text: string; color: string }; title?: string; children?: Snippet; oncontextmenu?: (e: MouseEvent) => void } = $props()
	const setTint = getContext<((c: string) => void) | undefined>('tinta-pagina')
	$effect(() => setTint?.(tint))
	const shrink = $derived(Math.min(1, Math.max(0, scrollY / 280)))
</script>

<div class="bg" style:--tint={tint} style:height="max(0px, calc(72vh - {scrollY * 0.5}px))"></div>
<div class="hero" role="presentation" oncontextmenu={(e) => oncontextmenu?.(e)}>
	<div class="art" style:transform="translateY({scrollY * 0.5}px) scale({1 - shrink * 0.35})" style:opacity={1 - shrink}>
		<Cover id={cover} {src} size={600} eager {placeholder} {band} />
	</div>
	{#if children}<div class="info" style:--chars={Math.max(6, title.length)}>{@render children()}</div>{/if}
</div>

<style>
	.bg { position: absolute; top: 0; left: 0; right: 0; background: linear-gradient(var(--tint) 0%, color-mix(in srgb, var(--tint) 75%, var(--base)) 42%, color-mix(in srgb, var(--tint) 28%, var(--base)) 72%, var(--base) 100%); transition: background 0.4s; pointer-events: none; }
	/* tirando giu' in cima iOS fa rimbalzare la pagina: sopra deve esserci ancora
	   la tinta, non il fondo nero sotto una barra di stato colorata */
	.bg::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 100vh; background: var(--tint); }
	.hero { position: relative; display: flex; flex-direction: column; align-items: center; padding: calc(var(--safe-top) + 58px) 0 0; }
	.hero > .art { margin-bottom: 20px; }
	.info { align-self: stretch; }
	:global(html.desktop) .hero { flex-direction: row; align-items: flex-end; gap: 24px; padding: 72px 24px 24px; }
	:global(html.desktop) .hero > .art { width: clamp(128px, 22%, 232px); margin: 0; transform: none !important; opacity: 1 !important; flex: none; }
	:global(html.desktop) .info { flex: 1; min-width: 0; align-self: flex-end; }
	:global(html.desktop) .info :global(h1) { font-size: clamp(32px, calc(110cqi / var(--chars)), 96px); font-weight: 800; letter-spacing: -0.04em; line-height: 1.05; margin: 8px 0 12px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; padding-bottom: 0.08em; }
	.art { width: min(232px, 58vw); box-shadow: 0 10px 36px rgb(0 0 0 / 0.5); transform-origin: 50% 100%; }
</style>
