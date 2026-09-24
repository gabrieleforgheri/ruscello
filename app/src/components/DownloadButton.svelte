<script lang="ts">
	import { downloads } from '../lib/offline.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* Il tasto download di album, playlist e brani che ti piacciono, come
	 * Spotify: la freccia; mentre scarica un cerchio verde che si riempie;
	 * finito, la freccia verde piena. A meta' (app chiusa, brani non riusciti)
	 * il cerchio resta com'e' e il tasto riprende. */
	let { id, onclick, size = 26 }: { id: string; onclick: () => void; size?: number } = $props()
	const state = $derived(downloads.state(id))
	const fraction = $derived(downloads.fraction(id))
	const R = 10
	const C = 2 * Math.PI * R
	const label = $derived(
		state === 'done' ? t('Rimuovi download') : state === 'downloading' ? t('Annulla download ({0}%)', Math.round(fraction * 100)) : state === 'partial' ? t('Riprendi download') : t('Scarica')
	)
</script>

<button class="dl press" class:on={state === 'done'} {onclick} aria-label={label} title={label}>
	{#if state === 'downloading' || state === 'partial'}
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
			<circle cx="12" cy="12" r={R} fill="none" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.6" />
			<circle class="arc" class:still={state === 'partial'} cx="12" cy="12" r={R} fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - Math.max(0.03, fraction))} transform="rotate(-90 12 12)" />
			<path d="M12 7.5v8M8.5 12.5 12 16l3.5-3.5" fill="none" stroke={state === 'downloading' ? 'var(--accent)' : 'currentColor'} stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	{:else}
		<Icon name={state === 'done' ? 'downloaded' : 'download'} {size} weight={1.6} />
	{/if}
</button>

<style>
	.dl { color: var(--text-2); display: grid; place-items: center; }
	.dl:hover { color: var(--text); }
	.dl.on { color: var(--accent); }
	.arc { transition: stroke-dashoffset 0.4s var(--ease); }
	.arc.still { stroke: currentColor; }
</style>
