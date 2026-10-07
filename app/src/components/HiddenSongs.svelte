<script lang="ts">
	import { library } from '../lib/library.svelte.ts'
	import { hidden } from '../lib/smart.ts'
	import { hiddenState, loadHidden, toggleHiddenIn, togglePlaylistTaste, toggleSnooze, toggleTaste } from '../lib/hidden.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'

	/* Everything hidden, and how to bring it back: Smart Shuffle's "−" playlist by playlist,
	 * songs hidden in an album or playlist, snoozed songs, and what is out of the taste profile. */
	loadHidden()
	const rows = $derived(hiddenState.rows)
	const listName = (id: string) => (id === 'liked' ? t('Brani che ti piacciono') : (library.playlists.find((p) => p.id === id)?.name ?? t('Playlist')))
	function why(r: (typeof rows)[number]) {
		if (r.context === 'rimanda') return t('Posticipato')
		if (r.context === 'gusto' || r.context === 'gusto-playlist') return t('Escluso dal profilo dei gusti')
		if (r.context.startsWith('salta:')) return t('Nascosto in {0}', r.where ?? '')
		return t('Tolto dai consigli di {0}', listName(r.context))
	}
	async function show(r: (typeof rows)[number]) {
		if (r.playlist) return togglePlaylistTaste(r.playlist)
		const song = r.song!
		if (r.context === 'rimanda') return toggleSnooze(song)
		if (r.context === 'gusto') return toggleTaste(song)
		if (r.context.startsWith('salta:')) return toggleHiddenIn({ id: r.context.slice(6), title: r.where ?? '' }, song)
		try {
			await hidden('DELETE', r.context, song.id)
			hiddenState.rows = hiddenState.rows.filter((x) => x !== r)
		} catch {
			toast(t('Non è stato possibile salvare'))
		}
	}
</script>

<div class="sheet-head"><h3>{t('Brani nascosti')}</h3></div>
<div class="list">
	{#if hiddenState.loaded && !rows.length}
		<p class="empty">{t('Qui compaiono i brani che nascondi, posticipi o escludi dal profilo dei gusti, e i consigli dello Smart Shuffle che togli col −.')}</p>
	{/if}
	{#each rows as r (r.context + (r.song?.id ?? r.playlist?.id))}
		<div class="row">
			<span class="art"><Cover id={r.song?.coverArt} size={120} placeholder={r.playlist ? 'playlist' : 'note'} /></span>
			<span class="text"><span class="name ellipsis">{r.song?.title ?? r.playlist?.name}</span><span class="sub ellipsis">{r.song ? `${r.song.artist} • ` : ''}{why(r)}</span></span>
			<button class="show press-soft" onclick={() => show(r)}>{r.context.startsWith('gusto') ? t('Includi') : t('Mostra')}</button>
		</div>
	{/each}
</div>
<style>
	.sheet-head { padding: 6px 20px 10px; }
	h3 { font-size: 15px; font-weight: 700; color: var(--text-2); }
	.list { overflow-y: auto; padding: 4px 0 16px; flex: 1; min-height: 0; }
	.row { display: flex; align-items: center; gap: 12px; padding: 6px 16px; }
	.art { width: 40px; flex: none; border-radius: 4px; overflow: hidden; }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.name { font-size: 15px; }
	.sub { font-size: 13px; color: var(--text-2); }
	.show { flex: none; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--text-3); font-size: 13px; font-weight: 700; }
	.empty { padding: 12px 20px; color: var(--text-2); font-size: 14px; }
</style>
