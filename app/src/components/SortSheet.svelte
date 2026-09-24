<script lang="ts">
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	/* "Ordina per": una scelta fra poche, con la spunta verde. */
	let { title = t('Ordina per'), options, selected, onselect }: { title?: string; options: [string, string][]; selected: string; onselect: (value: string) => void } = $props()
</script>

<div class="sheet-head"><h3>{title}</h3></div>
<div class="list">
	{#each options as [value, label]}
		<button class="opt" class:on={value === selected} onclick={() => (onselect(value), closeSheet())}>
			{label}
			{#if value === selected}<Icon name="check" size={20} />{/if}
		</button>
	{/each}
</div>

<style>
	.sheet-head { padding: 4px 20px 10px; }
	h3 { font-size: 16px; font-weight: 700; }
	.list { overflow-y: auto; padding-bottom: 12px; }
	.opt { width: 100%; display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; font-size: 16px; text-align: left; }
	.opt.on { color: var(--accent); }
</style>
