<script lang="ts">
	import { setContext } from 'svelte'
	import type { Route } from '../lib/router.svelte.ts'
	import { statusbar, BASE } from '../lib/statusbar.svelte.ts'
	import Home from '../pages/Home.svelte'
	import Search from '../pages/Search.svelte'
	import Library from '../pages/Library.svelte'
	import Album from '../pages/Album.svelte'
	import Artist from '../pages/Artist.svelte'
	import ArtistAlbums from '../pages/ArtistAlbums.svelte'
	import Playlist from '../pages/Playlist.svelte'
	import Liked from '../pages/Liked.svelte'
	import Genre from '../pages/Genre.svelte'
	import Albums from '../pages/Albums.svelte'
	import Settings from '../pages/Settings.svelte'
	import Stats from '../pages/Stats.svelte'
	import Downloads from '../pages/Downloads.svelte'
	import History from '../pages/History.svelte'
	import WhatsNew from '../pages/WhatsNew.svelte'
	import BlendInvite from '../pages/BlendInvite.svelte'
	import JamJoin from '../pages/JamJoin.svelte'

	/* Una pagina della pila: il suo scorrimento e, dentro, la schermata. */
	let { route, active }: { route: Route; active: boolean } = $props()
	let scrollY = $state(0)

	// la tinta della pagina (copertina, foto dell'artista) colora la barra di stato
	let tint = $state<string>()
	setContext('tinta-pagina', (c: string) => (tint = c))
	$effect(() => {
		if (active) statusbar.page = tint ?? BASE
	})
</script>

<div class="scroll" onscroll={(e) => (scrollY = e.currentTarget.scrollTop)}>
	{#if route.name === 'home'}<Home {scrollY} {active} />
	{:else if route.name === 'search'}<Search {scrollY} {active} />
	{:else if route.name === 'library'}<Library {scrollY} />
	{:else if route.name === 'album'}<Album id={route.id} song={route.song} {scrollY} />
	{:else if route.name === 'artist'}<Artist id={route.id} {scrollY} />
	{:else if route.name === 'artist-albums'}<ArtistAlbums id={route.id} />
	{:else if route.name === 'playlist'}<Playlist id={route.id} key={route.key} {scrollY} />
	{:else if route.name === 'liked'}<Liked {scrollY} />
	{:else if route.name === 'genre'}<Genre id={route.id} {scrollY} />
	{:else if route.name === 'albums'}<Albums type={route.id} title={route.title} />
	{:else if route.name === 'settings'}<Settings />
	{:else if route.name === 'stats'}<Stats />
	{:else if route.name === 'downloads'}<Downloads />
	{:else if route.name === 'history'}<History {scrollY} />
	{:else if route.name === 'news'}<WhatsNew {scrollY} />
	{:else if route.name === 'blend'}<BlendInvite token={route.token} />
	{:else if route.name === 'jam'}<JamJoin id={route.id} />
	{/if}
</div>

<style>
	.scroll { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior-y: contain; padding-bottom: calc(var(--dock-h) + 24px); }
</style>
