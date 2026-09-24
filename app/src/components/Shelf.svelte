<script lang="ts" generics="T">
	import type { Snippet } from 'svelte'
	/* Una fila orizzontale di card: scorre col dito e lascia intravedere la successiva. */
	let { items, card }: { items: T[]; card: Snippet<[T]> } = $props()
</script>

<div class="shelf">
	{#each items as item}
		{@render card(item)}
	{/each}
</div>

<style>
	.shelf { display: flex; align-items: flex-start; gap: var(--card-gap); overflow-x: auto; overscroll-behavior-x: contain; padding: 0 var(--pad) 4px; scroll-padding: 0 var(--pad); scroll-snap-type: x proximity; scrollbar-width: none; }
	.shelf::-webkit-scrollbar { display: none; }
	.shelf > :global(*) { scroll-snap-align: start; }
</style>
