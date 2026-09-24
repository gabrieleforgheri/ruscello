<script lang="ts">
	import { getContext } from 'svelte'
	import Cover from './Cover.svelte'
	/* La testata di album e playlist (AlbumView.swift): la tinta della
	 * copertina sfuma dall'alto nel fondo; la copertina rimpicciolisce e
	 * svanisce mentre si scorre. */
	let { cover, src, tint, scrollY, placeholder = 'note' }: { cover?: string; src?: string; tint: string; scrollY: number; placeholder?: 'note' | 'playlist' } = $props()
	const setTint = getContext<((c: string) => void) | undefined>('tinta-pagina')
	$effect(() => setTint?.(tint))
	const shrink = $derived(Math.min(1, Math.max(0, scrollY / 280)))
</script>

<div class="bg" style:--tint={tint} style:height="max(0px, calc(72vh - {scrollY * 0.5}px))"></div>
<div class="hero">
	<div class="art" style:transform="translateY({scrollY * 0.5}px) scale({1 - shrink * 0.35})" style:opacity={1 - shrink}>
		<Cover id={cover} {src} size={600} eager {placeholder} />
	</div>
</div>

<style>
	.bg { position: absolute; top: 0; left: 0; right: 0; background: linear-gradient(var(--tint) 0%, color-mix(in srgb, var(--tint) 75%, var(--base)) 42%, color-mix(in srgb, var(--tint) 28%, var(--base)) 72%, var(--base) 100%); transition: background 0.4s; pointer-events: none; }
	/* tirando giu' in cima iOS fa rimbalzare la pagina: sopra deve esserci ancora
	   la tinta, non il fondo nero sotto una barra di stato colorata */
	.bg::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 100vh; background: var(--tint); }
	.hero { position: relative; display: flex; justify-content: center; padding: calc(var(--safe-top) + 58px) 0 20px; }
	.art { width: min(232px, 58vw); box-shadow: 0 10px 36px rgb(0 0 0 / 0.5); transform-origin: 50% 100%; }
</style>
