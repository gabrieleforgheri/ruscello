<script lang="ts">
	import { router } from './lib/router.svelte.ts'
	import Home from './pages/Home.svelte'
	import Album from './pages/Album.svelte'
	import MiniPlayer from './components/MiniPlayer.svelte'
</script>

<main>
	{#key router.route}
		{#if router.route.name === 'album'}
			<Album id={router.route.id} />
		{:else}
			<Home />
		{/if}
	{/key}
</main>
<div class="dock"><MiniPlayer /></div>

<style>
	main { height: 100%; overflow-y: auto; -webkit-overflow-scrolling: touch; padding-bottom: calc(var(--mini-h) + var(--safe-bottom) + 24px); }
	.dock { position: fixed; left: 8px; right: 8px; bottom: calc(var(--safe-bottom) + 8px); }
</style>
