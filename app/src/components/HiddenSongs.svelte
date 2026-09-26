<script lang="ts">
	import { onMount } from 'svelte'
	import { library } from '../lib/library.svelte.ts'
	import { hidden } from '../lib/smart.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import type { Song } from '../lib/subsonic.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'

	/* I brani tolti col "-" dai consigli dello Smart Shuffle, playlist per
	 * playlist (src/mixes.ts). Toccando "mostra" tornano fra i consigli. */
	let rows = $state<{ context: string; song: Song }[]>()
	onMount(() => {
		fetch('/app/api/nascosti', { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : Promise.reject()))
			.then((r) => (rows = r))
			.catch(() => ((rows = []), toast(t('Non è stato possibile caricare'))))
	})

	const where = (context: string) =>
		context === 'liked' ? t('Brani che ti piacciono') : (library.playlists.find((p) => p.id === context)?.name ?? t('Playlist'))

	async function show(row: { context: string; song: Song }) {
		try {
			await hidden('DELETE', row.context, row.song.id)
			rows = rows!.filter((r) => r !== row)
		} catch {
			toast(t('Non è stato possibile salvare'))
		}
	}
</script>

<div class="sheet-head"><h3>{t('Brani nascosti')}</h3></div>
<div class="list">
	{#if rows && !rows.length}
		<p class="empty">{t('Qui compaiono i consigli dello Smart Shuffle che togli col −.')}</p>
	{/if}
	{#each rows ?? [] as row (row.context + row.song.id)}
		<div class="row">
			<span class="art"><Cover id={row.song.coverArt} size={120} /></span>
			<span class="text"><span class="name ellipsis">{row.song.title}</span><span class="sub ellipsis">{row.song.artist} • {where(row.context)}</span></span>
			<button class="show press-soft" onclick={() => show(row)}>{t('Mostra')}</button>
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
