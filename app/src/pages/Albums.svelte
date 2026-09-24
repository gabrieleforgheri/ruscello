<script lang="ts">
	import { albumList, type Album } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import TopBar from '../components/TopBar.svelte'
	import Card from '../components/Card.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* "Mostra tutto" di una fila della Home (AlbumCollectionView.swift). */
	let { type, title }: { type: string; title: string } = $props()
	let albums = $state<Album[]>([])
	$effect(() => {
		albumList(type, 60).then((a) => (albums = a)).catch(() => {})
	})
</script>

<TopBar {title} />
<h1>{title}</h1>
<div class="grid">
	{#each albums as a (a.id)}
		<Card cover={a.coverArt} title={a.name} subtitle={a.artist} size="100%" onclick={() => go({ name: 'album', id: a.id })} onmenu={() => openSheet(CollectionActions, { target: { kind: 'album', value: a } })} />
	{/each}
</div>

<style>
	h1 { font-size: 24px; font-weight: 700; padding: calc(var(--safe-top) + 60px) var(--pad) 16px; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 20px 14px; padding: 0 var(--pad); }
</style>
