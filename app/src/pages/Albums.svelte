<script lang="ts">
	import { albumList, type Album, type Playlist } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { handleCollectionMenu } from '../lib/menus.ts'
	import TopBar from '../components/TopBar.svelte'
	import Card from '../components/Card.svelte'
	import { CHARTS, getMixes, mixBand, mixSubtitle, mixTitle, type MixCard } from '../lib/mixes.ts'

	/* "Mostra tutto" di una fila della Home (AlbumCollectionView.swift): albums, or every
	 * country's Top 50 for the charts shelf. */
	let { type, title }: { type: string; title: string } = $props()
	let albums = $state<Album[]>([])
	let charts = $state<MixCard[]>([])
	$effect(() => {
		if (type === CHARTS) getMixes().then((m) => (charts = m.charts)).catch(() => {})
		else albumList(type, 60).then((a) => (albums = a)).catch(() => {})
	})
</script>

<TopBar {title} />
<h1>{title}</h1>
<div class="grid">
	{#each charts as m (m.id)}
		<Card cover={m.coverArt} title={mixTitle(m)} subtitle={mixSubtitle(m)} band={mixBand(m)} size="100%" onclick={() => go({ name: 'playlist', id: m.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'playlist', value: { id: m.id, name: mixTitle(m), coverArt: m.coverArt } as Playlist })} />
	{/each}
	{#each albums as a (a.id)}
		<Card cover={a.coverArt} title={a.name} subtitle={a.artist} size="100%" onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'album', value: a })} />
	{/each}
</div>

<style>
	h1 { font-size: 24px; font-weight: 700; padding: calc(var(--safe-top) + 60px) var(--pad) 16px; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 20px 14px; padding: 0 var(--pad); }
</style>
