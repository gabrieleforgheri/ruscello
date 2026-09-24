<script lang="ts">
	import { nowLyrics } from '../lib/lyrics.svelte.ts'
	import { activeLine, isSynced } from '../lib/lyrics.ts'
	import { player } from '../lib/player.svelte.ts'
	import { t } from '../lib/i18n.ts'

	/* L'anteprima del testo sotto il player (LyricsCard): qualche riga attorno
	 * a quella cantata; "Mostra il testo" apre il testo a tutto schermo. */
	let { tint, onopen }: { tint: string; onopen: () => void } = $props()
	const lines = $derived(nowLyrics.value?.line ?? [])
	const synced = $derived(isSynced(nowLyrics.value))
	const at = $derived(synced ? Math.max(0, activeLine(lines, player.time)) : 0)
	const preview = $derived(lines.slice(at, at + 4).map((l) => l.value || '♪'))
</script>

{#if lines.length}
	<button class="card" style:background={tint} onclick={onopen}>
		<p class="label">{t('Anteprima del testo')}</p>
		{#each preview as line, i}
			<p class="line" class:now={synced && i === 0}>{line}</p>
		{/each}
		<span class="more">{t('Mostra il testo')}</span>
	</button>
{/if}

<style>
	.card { display: block; width: 100%; text-align: left; border-radius: 16px; padding: 18px; }
	.label { font-size: 16px; font-weight: 700; margin-bottom: 14px; }
	.line { font-size: 21px; font-weight: 700; line-height: 1.3; color: rgb(0 0 0 / 0.38); margin-bottom: 6px; }
	.line.now { color: #fff; }
	.more { display: inline-block; margin-top: 8px; font-size: 14px; font-weight: 700; padding: 0 18px; height: 36px; line-height: 36px; border-radius: 999px; background: #fff; color: #000; }
</style>
