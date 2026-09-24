<script lang="ts">
	import type { Snippet } from 'svelte'
	/* I filtri a pillola in cima a Home, Libreria e ricerca: verdi quando scelti. */
	let { selected = false, onclick, children }: { selected?: boolean; onclick: () => void; children: Snippet } = $props()
</script>

<button class="chip press-soft" class:selected {onclick} aria-pressed={selected}>{@render children()}</button>

<style>
	.chip { flex: none; font-size: 13px; padding: 8px 13px; border-radius: 999px; background: var(--surface-highlight); color: var(--text); white-space: nowrap; }
	.selected { background: var(--accent); color: #000; }
</style>
