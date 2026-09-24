<script lang="ts">
	import { library } from '../lib/library.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { go, type Route } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { openMenu } from '../lib/menu.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import Cover from '../components/Cover.svelte'
	import Chip from '../components/Chip.svelte'
	import Icon from '../components/Icon.svelte'
	import Avatar from '../components/Avatar.svelte'
	import SortSheet from '../components/SortSheet.svelte'
	import CreateSheet from '../components/CreateSheet.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* La tua libreria (LibraryView.swift): "Brani che ti piacciono" fissato in
	 * cima, poi playlist, album e artisti salvati, con filtri, ordinamento e
	 * lista o griglia. Sul computer sta sempre nella colonna a sinistra
	 * (`side`), come "La tua libreria" di Spotify desktop. */
	let { scrollY, side = false }: { scrollY: number; side?: boolean } = $props()
	// la sorgente che sta suonando ha il titolo verde, come in Spotify
	const playing = (kind: string, id: string) => player.context?.kind === kind && player.context.id === id

	type Filter = 'all' | 'playlist' | 'album' | 'artist' | 'downloaded'
	type Sort = 'recent' | 'alpha' | 'creator'
	type Item = { id: string; kind: 'playlist' | 'album' | 'artist'; title: string; subtitle: string; cover?: string; src?: string; order: number; route: Route; target: () => unknown }
	const pref = (k: string, d: string) => localStorage.getItem(`yg-music:libreria-${k}`) ?? d
	let filter = $state<Filter>('all')
	let sort = $state<Sort>(pref('ordine', 'recent') as Sort)
	let grid = $state(pref('vista', 'list') === 'grid')
	const save = (k: string, v: string) => localStorage.setItem(`yg-music:libreria-${k}`, v)

	const items = $derived.by((): Item[] => {
		let i = 0
		const all: Item[] = [
			...library.playlists.map((p) => ({ id: p.id, kind: 'playlist' as const, title: p.name, subtitle: t('Playlist • {0}', p.id.startsWith('dp-') ? 'Deezer' : (p.owner ?? me.name)), cover: p.coverArt, order: i++, route: { name: 'playlist' as const, id: p.id }, target: () => ({ kind: 'playlist', value: p }) })),
			...library.albums.map((a) => ({ id: a.id, kind: 'album' as const, title: a.name, subtitle: t('Album • {0}', a.artist ?? ''), cover: a.coverArt, order: i++, route: { name: 'album' as const, id: a.id }, target: () => ({ kind: 'album', value: a }) })),
			...library.artists.map((a) => ({ id: a.id, kind: 'artist' as const, title: a.name, subtitle: t('Artista'), src: a.artistImageUrl, cover: a.artistImageUrl ? undefined : a.id, order: i++, route: { name: 'artist' as const, id: a.id }, target: () => ({ kind: 'artist', value: a }) }))
		]
		let list = filter === 'all' ? all : filter === 'downloaded' ? all.filter((x) => downloads.has(x.id)) : all.filter((x) => x.kind === filter)
		if (sort === 'alpha') list = list.toSorted((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
		if (sort === 'creator') list = list.toSorted((a, b) => a.subtitle.localeCompare(b.subtitle) || a.title.localeCompare(b.title))
		return list
	})
	const showLiked = $derived(filter === 'all' || filter === 'playlist' || (filter === 'downloaded' && downloads.has('liked')))
	const SORTS: [Sort, string][] = [['recent', t('Aggiunti di recente')], ['alpha', t('Ordine alfabetico')], ['creator', t('Autore')]]
	const FILTERS: [Filter, string][] = [['playlist', t('Playlist')], ['album', t('Album')], ['artist', t('Artisti')], ['downloaded', t('Scaricati')]]
	const EMPTY: Record<Filter, [string, string]> = {
		all: [t('La libreria è vuota'), t('Aggiungi qualcosa per iniziare.')],
		playlist: [t('Nessuna playlist'), t('Tocca il più in alto a destra per crearne una.')],
		album: [t('Nessun album salvato'), t('Salva un album dalla sua pagina per ritrovarlo qui.')],
		artist: [t('Nessun artista seguito'), t('Segui un artista dalla sua pagina per ritrovarlo qui.')],
		downloaded: [t('Nessun contenuto scaricato'), t('Tocca la freccia in una pagina album o playlist per scaricarla.')]
	}
</script>

<div class="lib" class:side>
<div class="head" class:shadow={scrollY > 4}>
	<div class="title-row">
		{#if !side}<button class="me press" onclick={openMenu} aria-label={t('Profilo e impostazioni')}><Avatar name={me.name} size={32} /></button>{/if}
		<h1>{t('La tua libreria')}</h1>
		<button class="icon press" onclick={() => openSheet(CreateSheet, {})} aria-label={t('Crea')}><Icon name="plus" size={24} /></button>
	</div>
	<div class="chips">
		{#if filter !== 'all'}
			<button class="x press" onclick={() => (filter = 'all')} aria-label={t('Togli il filtro')}><Icon name="close" size={14} weight={2.6} /></button>
		{/if}
		{#each FILTERS.filter(([f]) => filter === 'all' || filter === f) as [f, label]}
			<Chip selected={filter === f} onclick={() => (filter = filter === f ? 'all' : f)}>{label}</Chip>
		{/each}
	</div>
</div>

<div class="tools">
	<button class="sort" onclick={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: (v: string) => ((sort = v as Sort), save('ordine', v)) })}>
		<Icon name="sort" size={14} weight={2.2} />{SORTS.find(([s]) => s === sort)?.[1]}
	</button>
	<button class="icon press" onclick={() => ((grid = !grid), save('vista', grid ? 'grid' : 'list'))} aria-label={grid ? t('Vista a elenco') : t('Vista a griglia')}>
		<Icon name={grid ? 'list' : 'grid'} size={18} />
	</button>
</div>

<div class="items" class:grid>
	{#if showLiked}
		<button class="item" onclick={() => go({ name: 'liked' })}>
			<div class="art liked"><Icon name="heart-fill" size={grid ? 48 : 22} /></div>
			<div class="text">
				<p class="name ellipsis" class:now={playing('liked', 'liked')}>{t('Brani che ti piacciono')}</p>
				<p class="sub ellipsis"><span class="pin"><Icon name="pin" size={12} /></span>{tn(library.songs.length, 'Playlist • 1 brano', 'Playlist • {0} brani')}</p>
			</div>
		</button>
	{/if}
	{#each items as item (item.kind + item.id)}
		<button class="item" onclick={() => go(item.route)} oncontextmenu={(e) => (e.preventDefault(), openSheet(CollectionActions, { target: item.target() as never }))}>
			<div class="art" class:round={item.kind === 'artist'}><Cover id={item.cover} src={item.src} size={grid ? 300 : 140} round={item.kind === 'artist'} placeholder={item.kind === 'artist' ? 'artist' : item.kind === 'playlist' ? 'playlist' : 'note'} /></div>
			<div class="text">
				<p class="name ellipsis" class:now={playing(item.kind, item.id)}>{item.title}</p>
				<p class="sub ellipsis">
					{#if downloads.has(item.id)}<span class="dl"><Icon name="downloaded" size={12} /></span>{/if}{item.subtitle}
				</p>
			</div>
		</button>
	{/each}
</div>
{#if library.loaded && !items.length && !showLiked}
	<div class="empty"><p class="title">{EMPTY[filter][0]}</p><p>{EMPTY[filter][1]}</p></div>
{/if}
</div>

<style>
	.head { position: sticky; top: 0; z-index: 5; background: var(--base); padding-top: var(--safe-top); transition: box-shadow 0.2s; }
	.head.shadow { box-shadow: 0 6px 12px rgb(0 0 0 / 0.5); }
	.title-row { display: flex; align-items: center; gap: 12px; padding: 10px var(--pad) 8px; }
	h1 { flex: 1; font-size: 22px; font-weight: 700; }
	.icon { color: var(--text); display: grid; place-items: center; }
	.chips { display: flex; gap: 8px; padding: 4px var(--pad) 12px; overflow-x: auto; scrollbar-width: none; }
	.x { width: 32px; height: 32px; border-radius: 50%; background: var(--surface-highlight); display: grid; place-items: center; flex: none; }
	.tools { display: flex; align-items: center; justify-content: space-between; padding: 8px var(--pad) 4px; background: #0b0b0b; }
	.sort { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; }
	.tools .icon { color: var(--text-2); }
	.items { background: #0b0b0b; min-height: 100dvh; padding: 4px 0 0; }
	.item { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px var(--pad); text-align: left; }
	.item:active { background: rgb(255 255 255 / 0.04); }
	.art { width: 64px; flex: none; border-radius: var(--art-r); overflow: hidden; }
	.art.round { border-radius: 50%; }
	.liked { aspect-ratio: 1; display: grid; place-items: center; background: linear-gradient(135deg, #450af5, #8e8ee5 60%, #c4efd9); color: #fff; }
	.text { min-width: 0; }
	.name { font-size: 16px; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 3px; display: flex; align-items: center; gap: 5px; }
	.pin { color: var(--accent); display: inline-flex; }
	.dl { color: var(--accent); display: inline-flex; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px 16px; padding: 8px var(--pad); }
	.grid .item { flex-direction: column; align-items: stretch; padding: 0; gap: 8px; }
	.grid .art { width: 100%; }
	.empty { padding: 48px 32px; text-align: center; font-size: 14px; color: var(--text-2); background: #0b0b0b; }
	.empty .title { font-size: 18px; font-weight: 700; color: var(--text); margin-bottom: 6px; }
	.name.now { color: var(--accent); }
	/* nella colonna del computer: righe piu' fitte che si evidenziano al passaggio */
	.side { --pad: 12px; }
	.side h1 { font-size: 16px; }
	.side .title-row { padding-top: 16px; }
	.side .icon { width: 32px; height: 32px; border-radius: 50%; }
	.side .icon:hover { background: rgb(255 255 255 / 0.08); color: var(--text); }
	.side .tools, .side .items, .side .empty { background: none; }
	.side .items { min-height: 0; padding: 4px 8px 8px; }
	.side .item { padding: 8px; border-radius: 6px; }
	.side .item:hover { background: rgb(255 255 255 / 0.07); }
	.side .art { width: 48px; }
	.side .name { font-size: 15px; }
	.side .sub { font-size: 13px; }
	.side .grid { padding: 8px 12px; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); }
	.side .grid .item { padding: 8px; }
</style>
