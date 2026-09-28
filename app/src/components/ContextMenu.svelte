<script lang="ts">
	import { contextMenu, type MenuItem } from '../lib/contextmenu.svelte.ts'
	import { popOverlay } from '../lib/router.svelte.ts'
	import Icon from './Icon.svelte'
	import { t } from '../lib/i18n.ts'

	/* Il menu del tasto destro (lib/contextmenu.svelte.ts). Si apre verso il
	 * basso a destra del puntatore, e dall'altra parte se non ci sta. */
	let el = $state<HTMLElement>()
	let w = $state(0)
	let h = $state(0)
	const left = $derived(Math.max(8, contextMenu.x + w + 8 > innerWidth ? contextMenu.x - w : contextMenu.x))
	const top = $derived(Math.max(8, contextMenu.y + h + 8 > innerHeight ? contextMenu.y - h : contextMenu.y))
	const pick = (item: MenuItem) => {
		popOverlay()
		item.run()
	}
	$effect(() => el?.querySelector('button')?.focus())
</script>

{#if contextMenu.items.length}
	<button class="veil" onclick={popOverlay} oncontextmenu={(e) => (e.preventDefault(), popOverlay())} aria-label={t('Chiudi')} tabindex="-1"></button>
	<div class="menu" role="menu" bind:this={el} bind:clientWidth={w} bind:clientHeight={h} style:left="{left}px" style:top="{top}px">
		{#each contextMenu.items as item}
			{#if item}
				<button class="item" class:accent={item.accent} class:danger={item.danger} role="menuitem" onclick={() => pick(item)}>
					<Icon name={item.icon} size={16} weight={1.8} /><span>{item.label}</span>{#if item.external}<span class="ext"><Icon name="external" size={14} weight={2} /></span>{/if}
				</button>
			{:else}
				<hr />
			{/if}
		{/each}
	</div>
{/if}

<style>
	.veil { position: fixed; inset: 0; z-index: 95; cursor: default; }
	.menu { position: fixed; z-index: 96; min-width: 200px; max-width: 320px; padding: 4px; border-radius: 4px; background: #282828; box-shadow: 0 16px 24px rgb(0 0 0 / 0.3), 0 6px 8px rgb(0 0 0 / 0.2); animation: pop 0.1s var(--ease); }
	@keyframes pop { from { opacity: 0; } }
	.item { width: 100%; display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 12px; border-radius: 2px; font-size: 14px; color: rgb(255 255 255 / 0.9); text-align: left; white-space: nowrap; }
	.item :global(svg) { color: var(--text-2); }
	.item span { flex: 1; }
	.item .ext { flex: none; }
	.item:hover, .item:focus-visible { background: #3e3e3e; color: var(--text); outline: none; }
	.item.accent :global(svg) { color: var(--accent); }
	.item.danger { color: #f3727f; }
	hr { border: 0; border-top: 1px solid rgb(255 255 255 / 0.1); margin: 4px 0; }
</style>
