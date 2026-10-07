<script lang="ts">
	import { contextMenu, type MenuItem } from '../lib/contextmenu.svelte.ts'
	import { popOverlay, whenClosed } from '../lib/router.svelte.ts'
	import Icon from './Icon.svelte'
	import { t } from '../lib/i18n.ts'

	/* Il menu del tasto destro (lib/contextmenu.svelte.ts). Si apre verso il
	 * basso a destra del puntatore, e dall'altra parte se non ci sta. */
	let el = $state<HTMLElement>()
	let w = $state(0)
	let h = $state(0)
	const left = $derived(Math.max(8, contextMenu.x + w + 8 > innerWidth ? contextMenu.x - w : contextMenu.x))
	const top = $derived(Math.max(8, contextMenu.y + h + 8 > innerHeight ? contextMenu.y - h : contextMenu.y))
	/* An item with `sub` (Add to playlist ▸) opens a second panel beside it,
	 * on hover or click, on the other side if it does not fit. */
	let sub = $state<{ items: (MenuItem | null)[]; y: number }>()
	let sw = $state(0)
	let sh = $state(0)
	const subLeft = $derived(left + w + sw > innerWidth - 8 ? left - sw + 4 : left + w - 4)
	const subTop = $derived(sub ? Math.max(8, Math.min(sub.y, innerHeight - sh - 8)) : 0)
	const pick = (item: MenuItem, e: MouseEvent) => {
		if (item.sub) return open(item, e)
		popOverlay()
		whenClosed(() => item.run?.())
	}
	const open = (item: MenuItem, e: MouseEvent) => (sub = item.sub && { items: item.sub, y: (e.currentTarget as HTMLElement).getBoundingClientRect().top - 4 })
	$effect(() => {
		contextMenu.items
		sub = undefined
	})
	$effect(() => el?.querySelector('button')?.focus())
</script>

{#snippet list(items: (MenuItem | null)[], top: boolean)}
	{#each items as item}
		{#if item}
			<button class="item" class:accent={item.accent} class:danger={item.danger} class:open={!!item.sub && sub?.items === item.sub} role="menuitem" aria-haspopup={item.sub ? 'menu' : undefined} onclick={(e) => pick(item, e)} onmouseenter={(e) => top && open(item, e)}>
				<Icon name={item.icon} size={16} weight={1.8} /><span>{item.label}</span>{#if item.external}<span class="ext"><Icon name="external" size={14} weight={2} /></span>{/if}{#if item.sub}<span class="ext"><Icon name="right" size={14} weight={2} /></span>{/if}
			</button>
		{:else}
			<hr />
		{/if}
	{/each}
{/snippet}

{#if contextMenu.items.length}
	<button class="veil" onclick={popOverlay} oncontextmenu={(e) => (e.preventDefault(), popOverlay())} aria-label={t('Chiudi')} tabindex="-1"></button>
	<div class="menu" role="menu" bind:this={el} bind:clientWidth={w} bind:clientHeight={h} style:left="{left}px" style:top="{top}px">
		{@render list(contextMenu.items, true)}
	</div>
	{#if sub}
		<div class="menu sub" role="menu" bind:clientWidth={sw} bind:clientHeight={sh} style:left="{subLeft}px" style:top="{subTop}px">
			{@render list(sub.items, false)}
		</div>
	{/if}
{/if}

<style>
	.veil { position: fixed; inset: 0; z-index: 95; cursor: default; }
	.menu { position: fixed; z-index: 96; min-width: 200px; max-width: 320px; padding: 4px; border-radius: 4px; background: #282828; box-shadow: 0 16px 24px rgb(0 0 0 / 0.3), 0 6px 8px rgb(0 0 0 / 0.2); animation: pop 0.1s var(--ease); }
	@keyframes pop { from { opacity: 0; } }
	.item { width: 100%; display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 12px; border-radius: 2px; font-size: 14px; color: rgb(255 255 255 / 0.9); text-align: left; white-space: nowrap; }
	.item :global(svg) { color: var(--text-2); }
	.item span { flex: 1; }
	.item .ext { flex: none; }
	.menu.sub { max-height: calc(100dvh - 16px); overflow-y: auto; }
	.item:hover, .item:focus-visible, .item.open { background: #3e3e3e; color: var(--text); outline: none; }
	.item.accent :global(svg) { color: var(--accent); }
	.item.danger { color: #f3727f; }
	hr { border: 0; border-top: 1px solid rgb(255 255 255 / 0.1); margin: 4px 0; }
</style>
