<script lang="ts">
	import { toasts } from '../lib/toast.svelte.ts'
	import { fly } from 'svelte/transition'
</script>

<div class="toasts" aria-live="polite">
	{#each toasts as t (t.key)}
		<p class="toast" transition:fly={{ y: 16, duration: 200 }}>
			{t.text}
			{#if t.action}<button onclick={() => { t.action!.run(); toasts.splice(toasts.indexOf(t), 1) }}>{t.action.label}</button>{/if}
		</p>
	{/each}
</div>

<style>
	.toasts { position: fixed; left: 16px; right: 16px; bottom: calc(var(--dock-h) + 12px); display: flex; justify-content: center; pointer-events: none; z-index: 60; }
	:global(html.desktop) .toasts { bottom: calc(var(--bar-h) + 24px); }
	.toast { background: #fff; color: #000; font-size: 14px; font-weight: 600; padding: 12px 16px; border-radius: 8px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.4); max-width: 480px; display: flex; align-items: center; gap: 16px; }
	.toast button { pointer-events: auto; color: #117a36; font-weight: 700; white-space: nowrap; }
</style>
