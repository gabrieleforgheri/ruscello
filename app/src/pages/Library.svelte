<script lang="ts">
	import { library, isOwn } from '../lib/library.svelte.ts'
	import { share, playlistRoute } from '../lib/share.ts'
	import { isMix, radioRoute } from '../lib/mixes.ts'
	import { addToPlaylist } from '../lib/save.ts'
	import { SONGS } from '../lib/selection.ts'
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
	import PlaylistEdit from '../components/PlaylistEdit.svelte'
	import ConfirmSheet from '../components/ConfirmSheet.svelte'
	import { api, getPlaylist, type Album, type Artist, type Playlist } from '../lib/subsonic.ts'
	import { recents } from '../lib/recents.svelte.ts'
	import { norm } from '../lib/sorting.ts'
	import { libFilter, type LibFilter } from '../lib/library-filter.svelte.ts'
	import { isPinned, pins, togglePin } from '../lib/pins.svelte.ts'
	import { layout, saveWidths } from '../lib/layout.svelte.ts'
	import { openContextMenu, type MenuItem } from '../lib/contextmenu.svelte.ts'
	import { songsOf } from '../lib/collection.ts'
	import { toast } from '../lib/toast.svelte.ts'

	/* La tua libreria (LibraryView.swift): i fissati in cima (all'inizio "Brani
	 * che ti piacciono"), poi playlist, album, artisti seguiti e quelli appena
	 * ascoltati, con filtri, ordinamento e lista o griglia. Sul computer sta
	 * sempre nella colonna a sinistra (`side`), come "La tua libreria" di
	 * Spotify desktop, e il tasto destro apre il menu accanto al puntatore. */
	/* `compact`: the desktop column dragged narrow, only covers like Spotify's
	 * collapsed library; the library icon opens it again. */
	let { scrollY, side = false, compact = false }: { scrollY: number; side?: boolean; compact?: boolean } = $props()
	// la sorgente che sta suonando ha il titolo verde, come in Spotify
	const playing = (kind: string, id: string) => player.context?.kind === kind && player.context.id === id

	type Filter = LibFilter
	type Sort = 'played' | 'recent' | 'alpha' | 'creator'
	type Item =
		| { kind: 'liked'; key: string; id: string; title: string; subtitle: string; cover?: string; src?: string; route: Route }
		| { kind: 'playlist'; key: string; id: string; title: string; subtitle: string; cover?: string; src?: string; route: Route; value: Playlist }
		| { kind: 'album'; key: string; id: string; title: string; subtitle: string; cover?: string; src?: string; route: Route; value: Album }
		| { kind: 'artist'; key: string; id: string; title: string; subtitle: string; cover?: string; src?: string; route: Route; value: Artist; followed: boolean }
	const pref = (k: string, d: string) => localStorage.getItem(`yg-music:libreria-${k}`) ?? d
	// "Recents" first, like Spotify: what was just played on this device (recents), then the rest as added
	let sort = $state<Sort>(pref('ordine', 'played') as Sort)
	// "Search in Your Library": the lens in the tools row opens the field, title and subtitle match
	let query = $state('')
	let searching = $state(false)
	let grid = $state(pref('vista', 'list') === 'grid')
	// songs dragged from a track list on the computer land in one of the user's playlists
	let over = $state('')
	const droppable = (item: Item, e: DragEvent) => item.kind === 'playlist' && isOwn(item.value) && !!e.dataTransfer?.types.includes(SONGS)
	function drop(item: Item, e: DragEvent) {
		over = ''
		if (!droppable(item, e)) return
		e.preventDefault()
		addToPlaylist(item.id, item.title, JSON.parse(e.dataTransfer!.getData(SONGS)))
	}
	const save = (k: string, v: string) => localStorage.setItem(`yg-music:libreria-${k}`, v)

	const items = $derived.by((): Item[] => {
		const followed = new Set(library.artists.map((a) => a.id))
		const all: Item[] = [
			{ kind: 'liked', key: 'liked', id: 'liked', title: t('Brani che ti piacciono'), subtitle: tn(library.songs.length, 'Playlist • 1 brano', 'Playlist • {0} brani'), route: { name: 'liked' } },
			...library.playlists.map((p): Item => ({ kind: 'playlist', key: `playlist:${p.id}`, id: p.id, title: p.name, subtitle: t('Playlist • {0}', p.id.startsWith('dp-') ? 'Deezer' : (p.owner ?? me.name)), cover: p.coverArt, route: { name: 'playlist', id: p.id }, value: p })),
			...library.mixes.map((p): Item => ({ kind: 'playlist', key: `playlist:${p.id}`, id: p.id, title: p.name, subtitle: t('Playlist • {0}', 'yG Music'), cover: p.coverArt, route: { name: 'playlist', id: p.id }, value: p })),
			...library.albums.map((a): Item => ({ kind: 'album', key: `album:${a.id}`, id: a.id, title: a.name, subtitle: t('Album • {0}', a.artist ?? ''), cover: a.coverArt, route: { name: 'album', id: a.id }, value: a })),
			...library.artists.map((a): Item => ({ kind: 'artist', key: `artist:${a.id}`, id: a.id, title: a.name, subtitle: t('Artista'), src: a.artistImageUrl, cover: a.artistImageUrl ? undefined : a.id, route: { name: 'artist', id: a.id }, value: a, followed: true })),
			// gli artisti appena ascoltati, anche se non li segui: come i recenti di Spotify
			...recents.people.filter((a) => !followed.has(a.id)).slice(0, 5).map((a): Item => ({ kind: 'artist', key: `artist:${a.id}`, id: a.id, title: a.name, subtitle: t('Artista'), cover: a.id, route: { name: 'artist', id: a.id }, value: { id: a.id, name: a.name }, followed: false }))
		]
		// scaricati senza salvarli in libreria: senza rete devono potersi ritrovare
		const unsaved = downloads.collections
			.filter((c) => c.kind !== 'liked' && !all.some((x) => x.id === c.id))
			.map((c): Item =>
				c.kind === 'album'
					? { kind: 'album', key: `album:${c.id}`, id: c.id, title: c.title, subtitle: t('Album • {0}', c.subtitle), cover: c.coverArt, route: { name: 'album', id: c.id }, value: { id: c.id, name: c.title, artist: c.subtitle, coverArt: c.coverArt } }
					: { kind: 'playlist', key: `playlist:${c.id}`, id: c.id, title: c.title, subtitle: t('Playlist • {0}', c.subtitle), cover: c.coverArt, route: { name: 'playlist', id: c.id }, value: { id: c.id, name: c.title, owner: c.subtitle, coverArt: c.coverArt } }
			)
		let list = libFilter.value === 'all' ? all : libFilter.value === 'downloaded' ? [...all, ...unsaved].filter((x) => downloads.state(x.id) !== 'none') : all.filter((x) => x.kind === libFilter.value || (libFilter.value === 'playlist' && x.kind === 'liked'))
		const q = norm(query.trim())
		if (q) list = list.filter((x) => norm(x.title).includes(q) || norm(x.subtitle).includes(q))
		if (sort === 'played') {
			const rank = new Map(recents.items.map((r, i) => [r.kind === 'liked' ? 'liked' : `${r.kind}:${r.id}`, i]))
			list = list.toSorted((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity))
		}
		if (sort === 'alpha') list = list.toSorted((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
		if (sort === 'creator') list = list.toSorted((a, b) => a.subtitle.localeCompare(b.subtitle) || a.title.localeCompare(b.title))
		// i fissati in cima, nell'ordine in cui sono stati fissati
		const pinned = pins.keys.flatMap((k) => list.filter((x) => x.key === k))
		return [...pinned, ...list.filter((x) => !pinned.includes(x))]
	})

	/* Il tasto destro: sul computer il menu accanto al puntatore, con le voci di
	 * Spotify che qui hanno senso; sul telefono (pressione lunga) il foglio di
	 * sempre. "Brani che ti piacciono" ha solo "Fissa". */
	// like Spotify on the computer: the play button over the cover, pause while it plays
	async function playItem(item: Item) {
		if (playing(item.kind, item.id)) return player.toggle()
		const songs = item.kind === 'liked' ? library.songs : await songsOf(item.kind === 'artist' ? { kind: 'artist', value: item.value } : item.kind === 'album' ? { kind: 'album', value: item.value } : { kind: 'playlist', value: item.value })
		player.playAll(songs, { kind: item.kind, title: item.title, id: item.id })
	}
	const enqueue = async (item: Item, where: 'next' | 'last') => {
		if (item.kind === 'liked') return
		player.enqueue(await songsOf(item.kind === 'artist' ? { kind: 'artist', value: item.value } : item.kind === 'album' ? { kind: 'album', value: item.value } : { kind: 'playlist', value: item.value }), where)
		toast(where === 'next' ? t('Riproduci dopo') : t('Aggiunto alla coda'))
	}
	function menu(e: MouseEvent, item: Item) {
		e.preventDefault()
		if (!layout.desktop) {
			if (item.kind !== 'liked') openSheet(CollectionActions, { target: item.kind === 'artist' ? { kind: 'artist', value: item.value } : item.kind === 'album' ? { kind: 'album', value: item.value } : { kind: 'playlist', value: item.value } })
			return
		}
		const pinned = isPinned(item.key)
		const pin: MenuItem = { icon: 'pin', label: pinned ? t('Togli dai fissati') : item.kind === 'artist' ? t('Fissa artista') : item.kind === 'album' ? t('Fissa album') : t('Fissa playlist'), run: () => togglePin(item.key), accent: pinned }
		const shareItem: MenuItem = { icon: 'share', label: t('Copia il link'), run: () => share(item.kind === 'playlist' ? playlistRoute(item.value) : item.route, item.title) }
		const queue: MenuItem[] = [
			{ icon: 'list', label: t('Aggiungi alla coda'), run: () => enqueue(item, 'last') },
			{ icon: 'queue', label: t('Riproduci dopo'), run: () => enqueue(item, 'next') }
		]
		const download = (target: never, songsTarget: Parameters<typeof songsOf>[0]): MenuItem => ({
			...downloads.action(item.id),
			run: async () => downloads.toggle(target, await songsOf(songsTarget))
		})
		const create: MenuItem = { icon: 'plus', label: t('Crea playlist'), run: () => openSheet(CreateSheet, {}) }
		if (item.kind === 'liked') return openContextMenu(e, [...queue, pin, shareItem])
		if (item.kind === 'artist') {
			const a = item.value
			return openContextMenu(e, [
				{ icon: item.followed ? 'close' : 'plus', label: item.followed ? t('Smetti di seguire') : t('Segui'), accent: item.followed, run: () => library.toggle({ kind: 'artist', value: a }) },
				pin,
				{ icon: 'radio', label: t("Vai alla radio dell'artista"), run: () => go(radioRoute(a.id)) },
				null,
				shareItem
			])
		}
		if (item.kind === 'album') {
			const a = item.value
			return openContextMenu(e, [
				...queue,
				{ icon: 'close', label: t('Rimuovi dalla libreria'), run: () => library.toggle({ kind: 'album', value: a }) },
				null,
				download({ kind: 'album', value: a } as never, { kind: 'album', value: a }),
				...(a.artistId ? [{ icon: 'artist', label: t("Vai all'artista"), run: () => go({ name: 'artist', id: a.artistId! }) } as MenuItem] : []),
				null,
				pin,
				shareItem
			])
		}
		const p = item.value
		const mix = isMix(p.id)
		const own = isOwn(p)
		const theirs = !own && !mix && !p.id.startsWith('dp-')
		openContextMenu(e, [
			...queue,
			...(own
				? [
						null,
						{ icon: 'pencil', label: t('Modifica dettagli'), run: async () => openSheet(PlaylistEdit, { playlist: await getPlaylist(p.id), onsaved: () => library.refreshPlaylists() }) } as MenuItem,
						{ icon: 'trash', label: t('Elimina'), danger: true, run: () => removePlaylist(p) } as MenuItem
					]
				: theirs
					? []
					: mix
					? [{ icon: 'close', label: t('Rimuovi dalla libreria'), run: () => library.toggleMix(p) } as MenuItem]
					: [{ icon: 'close', label: t('Rimuovi dalla libreria'), run: async () => (await library.toggle({ kind: 'album', value: p as unknown as Album }), library.refreshPlaylists()) } as MenuItem]),
			null,
			create,
			null,
			...(mix ? [] : [download({ kind: 'playlist', value: p } as never, { kind: 'playlist', value: p })]),
			pin,
			...(mix ? [] : [shareItem])
		])
	}
	function removePlaylist(p: Playlist) {
		openSheet(ConfirmSheet, {
			title: t('Vuoi eliminare {0}?', p.name),
			confirm: t('Elimina'),
			onconfirm: async () => {
				await api('deletePlaylist', { id: p.id })
				await library.refreshPlaylists()
				toast(t('Playlist eliminata'))
			}
		})
	}
	const SORTS: [Sort, string][] = [['played', t('Recenti')], ['recent', t('Aggiunti di recente')], ['alpha', t('Ordine alfabetico')], ['creator', t('Autore')]]
	const FILTERS: [Filter, string][] = [['playlist', t('Playlist')], ['album', t('Album')], ['artist', t('Artisti')], ['downloaded', t('Scaricati')]]
	const EMPTY: Record<Filter, [string, string]> = {
		all: [t('La libreria è vuota'), t('Aggiungi qualcosa per iniziare.')],
		playlist: [t('Nessuna playlist'), t('Tocca il più in alto a destra per crearne una.')],
		album: [t('Nessun album salvato'), t('Salva un album dalla sua pagina per ritrovarlo qui.')],
		artist: [t('Nessun artista seguito'), t('Segui un artista dalla sua pagina per ritrovarlo qui.')],
		downloaded: [t('Nessun contenuto scaricato'), t('Tocca la freccia in una pagina album o playlist per scaricarla.')]
	}
</script>

<div class="lib" class:side class:compact>
{#if compact}
	<div class="rail">
		<button class="icon press" onclick={() => { layout.libWidth = 300; saveWidths() }} title={t('Apri La tua libreria')}><Icon name="library" size={24} /></button>
		<button class="icon press" onclick={() => openSheet(CreateSheet, {})} title={t('Crea')}><Icon name="plus" size={24} /></button>
	</div>
{:else}
<div class="head" class:shadow={scrollY > 4}>
	<div class="title-row">
		{#if !side}<button class="me press" onclick={openMenu} aria-label={t('Profilo e impostazioni')}><Avatar name={me.name} avatar={me.avatar} size={32} /></button>{/if}
		<h1>{t('La tua libreria')}</h1>
		<button class="icon press" onclick={() => openSheet(CreateSheet, {})} aria-label={t('Crea')}><Icon name="plus" size={24} /></button>
	</div>
	<div class="chips">
		{#if libFilter.value !== 'all'}
			<button class="x press" onclick={() => (libFilter.value = 'all')} aria-label={t('Togli il filtro')}><Icon name="close" size={14} weight={2.6} /></button>
		{/if}
		{#each FILTERS.filter(([f]) => libFilter.value === 'all' || libFilter.value === f) as [f, label]}
			<Chip selected={libFilter.value === f} onclick={() => (libFilter.value = libFilter.value === f ? 'all' : f)}>{label}</Chip>
		{/each}
	</div>
</div>

<div class="tools">
	<label class="find" class:open={searching || query}>
		<button class="icon press" data-find onclick={() => (searching = !searching)} aria-label={t('Cerca nella tua libreria')}><Icon name="search" size={16} weight={2.2} /></button>
		{#if searching || query}
			<input bind:value={query} type="search" placeholder={t('Cerca nella tua libreria')} {@attach (el) => { if (!query) el.focus() }} onblur={() => !query && (searching = false)} onkeydown={(e) => e.key === 'Escape' && ((query = ''), (searching = false))} />
		{/if}
	</label>
	<span class="grow"></span>
	<button class="sort" onclick={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: (v: string) => ((sort = v as Sort), save('ordine', v)) })}>
		<Icon name="sort" size={14} weight={2.2} />{SORTS.find(([s]) => s === sort)?.[1]}
	</button>
	<button class="icon press" onclick={() => ((grid = !grid), save('vista', grid ? 'grid' : 'list'))} aria-label={grid ? t('Vista a elenco') : t('Vista a griglia')}>
		<Icon name={grid ? 'list' : 'grid'} size={18} />
	</button>
</div>

{/if}
<div class="items" class:grid={grid && !compact}>
	{#each items as item (item.key)}
		<button
			class="item"
			class:over={over === item.key}
			onclick={() => go(item.route)}
			oncontextmenu={(e) => menu(e, item)}
			ondragover={(e) => droppable(item, e) && (e.preventDefault(), (e.dataTransfer!.dropEffect = 'copy'), (over = item.key))}
			ondragleave={() => over === item.key && (over = '')}
			ondrop={(e) => drop(item, e)}
			title={compact ? item.title : undefined}
		>
			<div class="cover">
				{#if item.kind === 'liked'}<div class="art liked"><Icon name="heart-fill" size={grid && !compact ? 48 : 22} /></div>
				{:else}<div class="art" class:round={item.kind === 'artist'}><Cover id={item.cover} src={item.src} size={grid ? 300 : 140} round={item.kind === 'artist'} placeholder={item.kind === 'artist' ? 'artist' : item.kind === 'playlist' ? 'playlist' : 'note'} /></div>{/if}
				{#if side && !(grid && !compact)}
					{@const on = playing(item.kind, item.id) && player.playing}
					<span class="hplay" class:round={item.kind === 'artist'} role="button" tabindex="-1" title={on ? t('Metti in pausa {0}', item.title) : t('Riproduci {0}', item.title)} onclick={(e) => (e.stopPropagation(), playItem(item))} onkeydown={() => {}}><Icon name={on ? 'pause' : 'play'} size={20} /></span>
				{/if}
			</div>
			<div class="text">
				<p class="name ellipsis" class:now={playing(item.kind, item.id)}>{item.title}</p>
				<p class="sub ellipsis">
					{#if isPinned(item.key)}<span class="pin"><Icon name="pin" size={12} /></span>{/if}{#if downloads.has(item.id)}<span class="dl"><Icon name="downloaded" size={12} /></span>{/if}{item.subtitle}
				</p>
			</div>
		</button>
	{/each}
</div>
{#if library.loaded && !items.length && !compact}
	{#if query.trim()}
		<div class="empty"><p class="title">{t('Nessun risultato per "{0}"', query.trim())}</p></div>
	{:else}
		<div class="empty"><p class="title">{EMPTY[libFilter.value][0]}</p><p>{EMPTY[libFilter.value][1]}</p></div>
	{/if}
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
	.sort { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; margin-right: 12px; }
	.grow { flex: 1; }
	.find { display: flex; align-items: center; gap: 6px; height: 32px; border-radius: 4px; padding: 0 4px; min-width: 0; }
	.find.open { background: #2a2a2a; flex: 0 1 220px; }
	.find input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 13px; user-select: text; -webkit-user-select: text; }
	.find input::-webkit-search-cancel-button { display: none; }
	.tools .icon { color: var(--text-2); }
	.items { background: #0b0b0b; min-height: 100dvh; padding: 4px 0 0; }
	.item { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px var(--pad); text-align: left; }
	.item:active { background: rgb(255 255 255 / 0.04); }
	.item.over { background: rgb(255 255 255 / 0.1); box-shadow: inset 0 0 0 2px var(--accent); }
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
	.grid .art, .grid .cover { width: 100%; }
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
	.cover { position: relative; flex: none; }
	.hplay { display: none; }
	:global(html.desktop) .side .hplay { display: grid; place-items: center; position: absolute; inset: 0; border-radius: 4px; background: rgb(0 0 0 / 0.5); color: #fff; opacity: 0; }
	:global(html.desktop) .side .hplay.round { border-radius: 50%; }
	:global(html.desktop) .side .item:hover .hplay { opacity: 1; }
	.side .name { font-size: 15px; }
	.side .sub { font-size: 13px; }
	.side .grid { padding: 8px 12px; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); }
	.side .grid .item { padding: 8px; }
	.rail { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 0 8px; }
	.compact .items { padding: 4px; }
	.compact .item { justify-content: center; }
	.compact .text { display: none; }
</style>
