<script lang="ts">
	import type { Snippet } from 'svelte'
	import { back } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* La barra in cima alle pagine di dettaglio (CollapsingNavBar): trasparente
	 * sopra la copertina, si riempie del colore della pagina e mostra il titolo
	 * quando la copertina esce dallo schermo. */
	let { title, progress = 1, tint = 'var(--base)', backdrop = false, trailing }: { title: string; progress?: number; tint?: string; backdrop?: boolean; trailing?: Snippet } = $props()
</script>

<div class="bar">
	<div class="fill" style:background={tint} style:opacity={progress}></div>
	<button class="back press" onclick={back} aria-label={t('Indietro')}>
		<span class="circle" style:opacity={backdrop ? 1 - progress : 0}></span>
		<Icon name="back" size={22} weight={2.4} />
	</button>
	<p class="title ellipsis" style:opacity={progress}>{title}</p>
	{#if trailing}{@render trailing()}{/if}
</div>

<style>
	.bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 4px; height: calc(48px + var(--safe-top)); padding: var(--safe-top) 8px 0; margin-bottom: calc(-48px - var(--safe-top)); }
	.fill { position: absolute; inset: 0; transition: background 0.4s; }
	.fill::after { content: ''; position: absolute; inset: 0; background: rgb(0 0 0 / 0.25); }
	.back { position: relative; width: 44px; height: 44px; display: grid; place-items: center; flex: none; }
	.circle { position: absolute; width: 32px; height: 32px; border-radius: 50%; background: rgb(0 0 0 / 0.35); }
	.back :global(svg) { position: relative; }
	.title { position: relative; flex: 1; font-size: 16px; font-weight: 700; }
</style>
