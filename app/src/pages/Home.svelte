<script lang="ts">
	import { api, type Album } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from '../components/Cover.svelte'

	type List = { albumList2: { album?: Album[] } }
	const shelf = (type: string) => api<List>('getAlbumList2', { type, size: 20 }).then((r) => r.albumList2.album ?? [])

	const hour = new Date().getHours()
	const greeting = hour < 5 ? t('Buonanotte') : hour < 13 ? t('Buongiorno') : hour < 18 ? t('Buon pomeriggio') : t('Buonasera')
	const shelves = [
		{ title: t('Ascoltati di recente'), albums: shelf('recent') },
		{ title: t('Aggiunti di recente'), albums: shelf('newest') }
	]
</script>

<div class="page">
	<h1>{greeting}</h1>
	{#each shelves as s}
		{#await s.albums then albums}
			{#if albums.length}
				<section>
					<h2>{s.title}</h2>
					<div class="shelf">
						{#each albums as album (album.id)}
							<button class="card" onclick={() => go(`/app/album/${album.id}`)}>
								<Cover id={album.coverArt} />
								<p class="name ellipsis">{album.name}</p>
								<p class="sub ellipsis">{album.artist}</p>
							</button>
						{/each}
					</div>
				</section>
			{/if}
		{/await}
	{/each}
</div>

<style>
	.page { padding-top: calc(var(--safe-top) + 12px); }
	h1 { font-size: 22px; font-weight: 700; padding: 0 var(--pad) 8px; }
	section { margin-top: var(--section); }
	h2 { font-size: 18px; font-weight: 700; padding: 0 var(--pad); margin-bottom: 12px; }
	/* la fila orizzontale scorre col dito e si ferma su una copertina */
	.shelf { display: flex; gap: var(--card-gap); overflow-x: auto; padding: 0 var(--pad); scroll-snap-type: x mandatory; scroll-padding: var(--pad); scrollbar-width: none; }
	.shelf::-webkit-scrollbar { display: none; }
	.card { flex: none; width: var(--shelf-card); text-align: left; scroll-snap-align: start; }
	.name { margin-top: 8px; font-size: 14px; font-weight: 600; }
	.sub { font-size: 13px; color: var(--text-2); }
	.card:active { opacity: 0.7; }
</style>
