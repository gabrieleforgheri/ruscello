<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { togglePanel, layout } from '../lib/layout.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { openSongMenu } from '../lib/menus.ts'
	import Cover from './Cover.svelte'

	/* "Next in queue" as in Spotify desktop, in the right panel and the
	 * full-window view: the next track (a click plays it) and "Open queue". */
	const next = $derived(player.upcoming[0]?.song)
	function openQueue() {
		layout.expanded = false
		if (layout.panel !== 'queue') togglePanel('queue')
	}
</script>

{#if next}
	<div class="card">
		<div class="next-head">
			<span>{t('Prossimo in coda')}</span>
			<button onclick={openQueue}>{t('Apri la coda')}</button>
		</div>
		<button class="next" onclick={() => player.next()} oncontextmenu={(e) => (e.preventDefault(), openSongMenu(e, next))}>
			<span class="art"><Cover id={next.coverArt} size={120} /></span>
			<span class="text"><span class="ellipsis nt">{next.title}</span><span class="ellipsis sub">{next.artist}</span></span>
		</button>
	</div>
{/if}

<style>
	.card { border-radius: 8px; background: var(--surface-highlight); padding: 16px; }
	.next-head { display: flex; justify-content: space-between; align-items: center; font-size: 16px; font-weight: 700; margin-bottom: 12px; }
	.next-head button { font-size: 14px; color: var(--text-2); }
	.next-head button:hover { color: var(--text); text-decoration: underline; }
	.next { width: 100%; display: flex; align-items: center; gap: 12px; padding: 6px; margin: -6px; border-radius: 6px; text-align: left; }
	.next:hover { background: rgb(255 255 255 / 0.07); }
	.art { width: 48px; flex: none; border-radius: 4px; overflow: hidden; }
	.text { min-width: 0; display: flex; flex-direction: column; }
	.nt { font-size: 16px; }
	.sub { font-size: 14px; color: var(--text-2); }
</style>
