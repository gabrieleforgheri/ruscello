<script lang="ts">
	import Icon, { type IconName } from './Icon.svelte'
	/* Una voce di menu: icona e testo, a tutta larghezza. */
	let { icon, label, onclick, accent = false, danger = false }: { icon: IconName; label: string; onclick: () => void; accent?: boolean; danger?: boolean } = $props()
</script>

<button class="action" class:accent class:danger {onclick}>
	<Icon name={icon} size={22} weight={1.7} />
	<span>{label}</span>
</button>

<style>
	.action { width: 100%; display: flex; align-items: center; gap: 16px; padding: 13px 20px; text-align: left; font-size: 16px; color: var(--text); }
	.action :global(svg) { color: var(--text-2); }
	.accent :global(svg) { color: var(--accent); }
	.danger, .danger :global(svg) { color: #f15e6c; }
	.action:active { background: rgb(255 255 255 / 0.06); }
</style>
