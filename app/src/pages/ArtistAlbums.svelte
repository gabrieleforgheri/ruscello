<script lang="ts">
	import { getArtist, type Artist } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import Cover from '../components/Cover.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* "Mostra tutto" della discografia: l'elenco completo, dal piu' recente. */
	let { id }: { id: string } = $props()
	let artist = $state<Artist>()
	$effect(() => {
		getArtist(id).then((a) => (artist = a))
	})
	const albums = $derived((artist?.album ?? []).toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0)))
</script>

<TopBar title={t('Discografia')} />
<div class="list">
	{#each albums as a (a.id)}
		<button class="row" onclick={() => go({ name: 'album', id: a.id })} oncontextmenu={(e) => (e.preventDefault(), openSheet(CollectionActions, { target: { kind: 'album', value: a } }))}>
			<div class="art"><Cover id={a.coverArt} size={160} /></div>
			<div class="text">
				<p class="name ellipsis">{a.name}</p>
				<p class="sub">{[a.year, (a.songCount ?? 0) <= 3 ? t('Singolo') : t('Album')].filter(Boolean).join(' • ')}</p>
			</div>
		</button>
	{/each}
</div>

<style>
	.list { padding-top: calc(var(--safe-top) + 56px); }
	.row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 8px var(--pad); text-align: left; }
	.art { width: 72px; flex: none; }
	.text { min-width: 0; }
	.name { font-size: 16px; font-weight: 600; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 3px; }
</style>
