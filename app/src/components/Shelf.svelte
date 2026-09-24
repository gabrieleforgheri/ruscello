<script lang="ts" generics="T">
	import type { Snippet } from 'svelte'
	import { layout } from '../lib/layout.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	/* Una fila orizzontale di card: scorre col dito e lascia intravedere la
	 * successiva. Sul computer si sfoglia con le frecce, come Spotify desktop,
	 * e non scorre ne' con la rotella ne' col trackpad: la card al passaggio
	 * sborda di 12px (Card.svelte), la fila scorreva in verticale di quei 12px
	 * e la pagina restava ferma. Il padding li contiene, overflow-y li chiude. */
	let { items, card }: { items: T[]; card: Snippet<[T]> } = $props()
	let el: HTMLElement
	let atStart = $state(true)
	let atEnd = $state(true)
	const update = () => {
		atStart = el.scrollLeft < 4
		atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
	}
	const page = (dir: 1 | -1) => el.scrollBy({ left: dir * (el.clientWidth - 80), behavior: 'smooth' })
	$effect(() => {
		void items.length
		update()
	})
</script>

<div class="wrap" role="presentation" onmouseenter={update}>
	<div class="shelf" bind:this={el} onscroll={update}>
		{#each items as item}
			{@render card(item)}
		{/each}
	</div>
	{#if layout.desktop}
		{#if !atStart}<button class="arrow left" onclick={() => page(-1)} aria-label={t('Indietro')}><Icon name="back" size={16} weight={2.6} /></button>{/if}
		{#if !atEnd}<button class="arrow right" onclick={() => page(1)} aria-label={t('Avanti')}><Icon name="right" size={16} weight={2.6} /></button>{/if}
	{/if}
</div>

<style>
	.wrap { position: relative; }
	.shelf { display: flex; align-items: flex-start; gap: var(--card-gap); overflow-x: auto; overscroll-behavior-x: contain; padding: 0 var(--pad) 4px; scroll-padding: 0 var(--pad); scroll-snap-type: x proximity; scrollbar-width: none; }
	.shelf::-webkit-scrollbar { display: none; }
	.shelf > :global(*) { scroll-snap-align: start; }
	:global(html.desktop) .shelf { overflow: hidden; padding-block: 12px; margin-block: -12px; }
	.arrow { position: absolute; top: calc(var(--shelf-card) / 2 - 4px); width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: rgb(0 0 0 / 0.72); color: var(--text); opacity: 0; transition: opacity 0.15s, transform 0.1s; z-index: 2; }
	.arrow:hover { transform: scale(1.06); background: rgb(0 0 0 / 0.85); }
	.wrap:hover .arrow, .arrow:focus-visible { opacity: 1; }
	.left { left: 8px; }
	.right { right: 8px; }
</style>
