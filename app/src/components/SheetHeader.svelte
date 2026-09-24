<script lang="ts">
	import Cover from './Cover.svelte'
	/* La testata di un menu: copertina, titolo, sottotitolo. Da qui si trascina giu'. */
	let { cover, src, title, subtitle, round = false }: { cover?: string; src?: string; title: string; subtitle?: string; round?: boolean } = $props()
</script>

<div class="sheet-head">
	<div class="art"><Cover id={cover} {src} size={120} {round} /></div>
	<div class="text">
		<p class="title ellipsis">{title}</p>
		{#if subtitle}<p class="sub ellipsis">{subtitle}</p>{/if}
	</div>
</div>

<style>
	.sheet-head { display: flex; align-items: center; gap: 12px; padding: 8px 20px 14px; border-bottom: 1px solid var(--divider); }
	.art { width: 52px; flex: none; }
	.text { min-width: 0; }
	.title { font-size: 16px; font-weight: 700; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 2px; }
</style>
