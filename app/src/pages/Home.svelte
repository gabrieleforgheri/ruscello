<script lang="ts">
	import { albumList, getAlbum, getGenres, getStarred, type Album, type Artist } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { online } from '../lib/network.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { openMenu } from '../lib/menu.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import Card from '../components/Card.svelte'
	import Cover from '../components/Cover.svelte'
	import Shelf from '../components/Shelf.svelte'
	import SectionHeader from '../components/SectionHeader.svelte'
	import Avatar from '../components/Avatar.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import Icon from '../components/Icon.svelte'

	/* La Home (HomeView.swift): in cima la griglia degli ultimi ascoltati, poi
	 * le file. Le file compaiono man mano che arrivano; l'ultima Home buona si
	 * ricorda, cosi' un singhiozzo del server non la svuota. I mix "Fatti per
	 * te" di Navify non ci sono (decisione dell'owner, PROGETTO.md). */
	let { scrollY }: { scrollY: number } = $props()

	type HomeData = { recent: Album[]; frequent: Album[]; newest: Album[]; artists: Artist[]; genres: { genre: string; albums: Album[] }[] }
	const SAVED = 'yg-music:home'
	let data = $state<HomeData>(JSON.parse(localStorage.getItem(SAVED) ?? 'null') ?? { recent: [], frequent: [], newest: [], artists: [], genres: [] })

	async function load() {
		const [recent, frequent, newest, starred, genres] = await Promise.all([
			albumList('recent', 12).catch(() => []),
			albumList('frequent', 12).catch(() => []),
			albumList('newest', 12).catch(() => []),
			getStarred().catch(() => undefined),
			getGenres().catch(() => [])
		])
		// una risposta vuota non cancella quello che si sta guardando
		if (recent.length) data.recent = recent
		if (frequent.length) data.frequent = frequent
		if (newest.length) data.newest = newest
		if (starred?.artist.length) data.artists = starred.artist
		const top = genres.filter((g) => (g.songCount ?? 0) > 0).toSorted((a, b) => (b.songCount ?? 0) - (a.songCount ?? 0)).slice(0, 4)
		const shelves = await Promise.all(top.map(async (g) => ({ genre: g.value, albums: await albumList('byGenre', 12, { genre: g.value }).catch(() => []) })))
		if (shelves.some((s) => s.albums.length)) data.genres = shelves.filter((s) => s.albums.length)
		try {
			localStorage.setItem(SAVED, JSON.stringify(data))
		} catch {}
	}
	load()

	const hour = new Date().getHours()
	const greeting = hour < 5 ? t('Buonanotte') : hour < 13 ? t('Buongiorno') : hour < 18 ? t('Buon pomeriggio') : t('Buonasera')
	const quick = $derived((data.recent.length ? data.recent : data.newest).slice(0, 8))
	const albumMenu = (a: Album) => openSheet(CollectionActions, { target: { kind: 'album', value: a } })
	const playAlbum = async (a: Album) => player.playList((await getAlbum(a.id)).song ?? [], 0, { kind: 'album', title: a.name, id: a.id })
</script>

{#snippet albumShelf(title: string, albums: Album[], type?: string)}
	<section>
		<SectionHeader {title} onall={type ? () => go({ name: 'albums', id: type, title }) : undefined} />
		<Shelf items={albums}>
			{#snippet card(a)}
				<Card cover={a.coverArt} title={a.name} subtitle={a.artist} onclick={() => go({ name: 'album', id: a.id })} onmenu={() => albumMenu(a)} onplay={() => playAlbum(a)} />
			{/snippet}
		</Shelf>
	</section>
{/snippet}

<div class="top" style:--bg="rgb(18 18 18 / {Math.min(1, scrollY / 60)})">
	<button class="me press" onclick={openMenu} aria-label={t('Profilo e impostazioni')}><Avatar name={me.name} size={32} /></button>
	<h1>{greeting}</h1>
</div>

<div class="page">
	{#if !online.value}
		<section class="offline">
			<h2>{t('Mentre non sei in linea')}</h2>
			<p>{t('Puoi ascoltare quello che hai scaricato.')}</p>
			{#if downloads.collections.length}
				<div class="quick">
					{#each downloads.collections as c (c.id)}
						<button class="tile press-soft" onclick={() => go(c.kind === 'liked' ? { name: 'liked' } : { name: c.kind, id: c.id })}>
							<div class="art"><Cover id={c.coverArt} size={120} /></div>
							<span>{c.title}</span>
						</button>
					{/each}
				</div>
			{:else}
				<p class="none"><Icon name="offline" size={36} />{t('Non hai ancora scaricato niente.')}</p>
			{/if}
		</section>
	{:else}
		{#if quick.length}
			<div class="quick">
				{#each quick as a (a.id)}
					<button class="tile press-soft" onclick={() => go({ name: 'album', id: a.id })} oncontextmenu={(e) => (e.preventDefault(), albumMenu(a))}>
						<div class="art"><Cover id={a.coverArt} size={120} /></div>
						<span>{a.name}</span>
					</button>
				{/each}
			</div>
		{/if}
		{#if data.recent.length}{@render albumShelf(t('Ascoltati di recente'), data.recent, 'recent')}{/if}
		{#if data.frequent.length}{@render albumShelf(t('Torna ad ascoltare'), data.frequent, 'frequent')}{/if}
		{#if data.artists.length}
			<section>
				<SectionHeader title={t('I tuoi artisti preferiti')} />
				<Shelf items={data.artists}>
					{#snippet card(a)}
						<Card src={a.artistImageUrl} cover={a.artistImageUrl ? undefined : a.id} title={a.name} subtitle={t('Artista')} round onclick={() => go({ name: 'artist', id: a.id })} onmenu={() => openSheet(CollectionActions, { target: { kind: 'artist', value: a } })} />
					{/snippet}
				</Shelf>
			</section>
		{/if}
		{#if data.newest.length}{@render albumShelf(t('Aggiunti di recente'), data.newest, 'newest')}{/if}
		{#each data.genres as g (g.genre)}
			<section>
				<SectionHeader title={t('Il meglio di {0}', g.genre)} onall={() => go({ name: 'genre', id: g.genre })} />
				<Shelf items={g.albums}>
					{#snippet card(a)}
						<Card cover={a.coverArt} title={a.name} subtitle={a.artist} onclick={() => go({ name: 'album', id: a.id })} onmenu={() => albumMenu(a)} onplay={() => playAlbum(a)} />
					{/snippet}
				</Shelf>
			</section>
		{/each}
	{/if}
</div>

<style>
	/* sul computer il profilo e' nella barra in alto */
	:global(html.desktop) .me { display: none; }
	.top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px; padding: calc(var(--safe-top) + 10px) var(--pad) 10px; background: var(--bg); }
	h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; }
	.page { padding-top: 8px; }
	.quick { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 0 var(--pad); margin-bottom: var(--section); }
	.tile { display: flex; align-items: center; gap: 8px; height: 52px; border-radius: 4px; background: rgb(255 255 255 / 0.1); overflow: hidden; text-align: left; padding-right: 8px; }
	.tile .art { width: 52px; flex: none; }
	.tile span { font-size: 13px; font-weight: 700; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	section { margin-bottom: var(--section); }
	.offline { padding: 0; }
	.offline h2 { font-size: 18px; font-weight: 700; padding: 0 var(--pad); }
	.offline > p { font-size: 13px; color: var(--text-2); padding: 4px var(--pad) 14px; }
	.none { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px var(--pad); color: var(--text-2); text-align: center; }
	@container (min-width: 820px) { .quick { grid-template-columns: repeat(4, 1fr); } }
</style>
