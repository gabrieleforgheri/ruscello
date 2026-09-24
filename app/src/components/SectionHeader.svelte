<script lang="ts">
	import { t } from '../lib/i18n.ts'
	/* Titolo di una sezione, con "Mostra tutto" quando c'e' altro. */
	let { title, subtitle, onall }: { title: string; subtitle?: string; onall?: () => void } = $props()
</script>

<div class="head">
	<div>
		<h2>{title}</h2>
		{#if subtitle}<p>{subtitle}</p>{/if}
	</div>
	{#if onall}<button class="all" onclick={onall}>{t('Mostra tutto')}</button>{/if}
</div>

<style>
	.head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 var(--pad); margin-bottom: 14px; }
	h2 { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
	p { font-size: 13px; color: var(--text-2); margin-top: 2px; }
	.all { font-size: 11.5px; color: var(--text-2); flex: none; }
</style>
