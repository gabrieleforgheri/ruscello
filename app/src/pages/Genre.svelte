<script lang="ts">
	import { albumList, songsByGenre, type Album, type Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import SongRow from '../components/SongRow.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import Card from '../components/Card.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* Un genere (GenreView.swift): i brani piu' ascoltati e gli album, dalle
	 * classifiche Deezer di quel genere (Ruscello, byGenre). */
	let { id, scrollY }: { id: string; scrollY: number } = $props()
	let albums = $state<Album[]>([])
	let songs = $state<Song[]>([])
	const sel = new Selection(() => songs)
	$effect(() => {
		albumList('byGenre', 30, { genre: id }).then((a) => (albums = a)).catch(() => {})
		songsByGenre(id, 30).then((s) => (songs = s)).catch(() => {})
	})
	const context = $derived({ kind: 'genre' as const, title: id, id })
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 40) / 50)))
</script>

<TopBar title={id} {progress} />
<div class="head">
	<h1>{id}</h1>
	{#if songs.length}<PlayButton playing={player.isFrom(context) && player.playing} onclick={() => player.playFrom(context, songs)} />{/if}
</div>
{#if songs.length}
	<h2>{t('Brani popolari')}</h2>
	{#each songs.slice(0, 10) as song, i (song.id)}
		<SongRow {song} look="ranked" rank={i + 1} onplay={() => player.playList(songs, i, context)} select={sel.row(i)} />
	{/each}
{/if}
{#if albums.length}
	<h2>{t('Album')}</h2>
	<div class="grid">
		{#each albums as a (a.id)}
			<Card cover={a.coverArt} title={a.name} subtitle={a.artist} size="100%" onclick={() => go({ name: 'album', id: a.id })} onmenu={() => openSheet(CollectionActions, { target: { kind: 'album', value: a } })} />
		{/each}
	</div>
{/if}

<style>
	.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: calc(var(--safe-top) + 64px) var(--pad) 16px; }
	h1 { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
	h2 { font-size: 18px; font-weight: 700; padding: 16px var(--pad) 8px; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 20px 14px; padding: 0 var(--pad); }
</style>
