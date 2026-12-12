<script lang="ts">
	import { albumList, getAlbum, getGenres, getStarred, type Album, type Artist, type Playlist } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { go, type Route } from '../lib/router.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { recents } from '../lib/recents.svelte.ts'
	import { handleCollectionMenu } from '../lib/menus.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { online } from '../lib/network.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { openMenu } from '../lib/menu.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { wrapped, loadWrapped, openWrapped, topSongs } from '../lib/wrapped.svelte.ts'
	import Card from '../components/Card.svelte'
	import Cover from '../components/Cover.svelte'
	import Shelf from '../components/Shelf.svelte'
	import SectionHeader from '../components/SectionHeader.svelte'
	import Avatar from '../components/Avatar.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import Icon from '../components/Icon.svelte'
	import Chip from '../components/Chip.svelte'
	import { CHARTS, getMixes, mixBand, mixSubtitle, mixTitle, NO_MIXES, type MixCard, type Mixes } from '../lib/mixes.ts'

	/* La Home (HomeView.swift): in cima la griglia degli ultimi ascoltati, poi
	 * le file. Le file compaiono man mano che arrivano; l'ultima Home buona si
	 * ricorda, cosi' un singhiozzo del server non la svuota. */
	let { scrollY, active = true }: { scrollY: number; active?: boolean } = $props()

	type Pick = { id: string; name: string; artist?: string; coverArt?: string }
	type HomeData = { recent: Album[]; frequent: Album[]; lately: { playlists: string[]; albums: Album[] }; forYou: Pick[]; because: { artist: { id: string; name: string }; artists: Artist[] }[]; charts: Album[]; artists: Artist[]; genres: { genre: string; albums: Album[] }[]; mixes: Mixes }
	const SAVED = 'yg-music:home2'
	const EMPTY: HomeData = { recent: [], frequent: [], lately: { playlists: [], albums: [] }, forYou: [], because: [], charts: [], artists: [], genres: [], mixes: NO_MIXES }
	const saved: Partial<HomeData> | null = JSON.parse(localStorage.getItem(SAVED) ?? 'null')
	// a copy saved by an older version can miss newer shelves (mixes.forYou, mixes.charts)
	let data = $state<HomeData>({ ...EMPTY, ...saved, mixes: { ...EMPTY.mixes, ...saved?.mixes } })

	/* Recenti veri, consigli e classifiche li compone il server (src/home.ts),
	 * partendo dagli artisti appena suonati qui (recents). */
	async function load() {
		const q = new URLSearchParams(recents.artists.map((a) => ['seme', a]))
		const [home, starred, genres, mixes] = await Promise.all([
			fetch(`/app/api/home?${q}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined),
			getStarred().catch(() => undefined),
			getGenres().catch(() => []),
			getMixes().catch(() => undefined)
		])
		// una risposta mancata non cancella quello che si sta guardando
		if (home) Object.assign(data, { recent: home.recent, frequent: home.frequent, lately: home.lately ?? EMPTY.lately, forYou: home.forYou, because: home.because, charts: home.charts.length ? home.charts : data.charts })
		if (starred) data.artists = starred.artist
		if (mixes) data.mixes = mixes
		const top = genres.filter((g) => (g.songCount ?? 0) > 0).toSorted((a, b) => (b.songCount ?? 0) - (a.songCount ?? 0)).slice(0, 4)
		const shelves = await Promise.all(top.map(async (g) => ({ genre: g.value, albums: await albumList('byGenre', 12, { genre: g.value }).catch(() => []) })))
		if (shelves.some((s) => s.albums.length)) data.genres = shelves.filter((s) => s.albums.length)
		try {
			localStorage.setItem(SAVED, JSON.stringify(data))
		} catch {}
	}
	load()

	/* La Home segue quello che succede: tornandoci, dopo un brano nuovo o un
	 * "mi piace" si ricarica (con un attimo di calma), cosi' recenti e consigli
	 * si allineano ai gusti senza ricaricare l'app. */
	let timer: ReturnType<typeof setTimeout>
	let first = true
	$effect(() => {
		void [active, recents.artists[0], library.songs.length]
		if (first) return void (first = false)
		clearTimeout(timer)
		if (active) timer = setTimeout(load, 1500)
	})

	/* Le pillole in cima, come Spotify (al posto del saluto): filtrano
	 * quadratini e file per tipo; i mix contano come playlist. */
	type Kind = 'all' | 'playlist' | 'album' | 'artist' | 'wrapped'
	const KINDS: [Kind, string][] = [['all', t('Tutti')], ['playlist', t('Playlist')], ['album', t('Album')], ['artist', t('Artisti')]]
	let kind = $state<Kind>('all')
	$effect(() => void loadWrapped())
	const show = (k: Kind) => kind === 'all' || kind === k
	const kindOf = (r: Route): Kind => (r.name === 'liked' || r.name === 'playlist' ? 'playlist' : r.name === 'artist' ? 'artist' : 'album')
	/* I quadratini in cima, come Spotify: prima le playlist che ascolti di piu'
	 * in questi giorni (quante sono), poi gli album piu' ascoltati, poi quello
	 * suonato di recente (album e artisti); per riempire i brani che ti piacciono,
	 * le altre playlist e, per chi e' appena arrivato, le classifiche. */
	type Tile = { key: string; title: string; cover?: string; round?: boolean; liked?: boolean; route: Route; album?: Album }
	const LIKED: Tile = { key: 'liked', title: t('Brani che ti piacciono'), liked: true, route: { name: 'liked' } }
	const albumTile = (a: Album): Tile => ({ key: 'album' + a.id, title: a.name, cover: a.coverArt, route: { name: 'album', id: a.id }, album: a })
	const playlistTile = (id: string): Tile | undefined => {
		if (id === 'liked') return LIKED
		const p = library.playlists.find((x) => x.id === id)
		return p && { key: 'playlist' + p.id, title: p.name, cover: p.coverArt, route: { name: 'playlist', id: p.id } }
	}
	const quick = $derived.by(() => {
		const lists = data.lately.playlists.map(playlistTile).filter((x) => !!x)
		const albums = data.lately.albums.map(albumTile)
		const recent = [
			...recents.items.map((r) => (r.kind === 'liked' ? LIKED : { key: r.kind + r.id, title: r.title, cover: r.cover, round: r.kind === 'artist', route: { name: r.kind, id: r.id } as Route })),
			...data.recent.map(albumTile)
		]
		// al massimo 4 playlist e 2 album frequenti: il resto e' per i recenti
		const tiles = [...lists.slice(0, 4), ...albums.slice(0, 2), ...recent, ...lists, ...albums]
		if (library.songs.length) tiles.push(LIKED)
		for (const p of library.playlists) tiles.push(playlistTile(p.id)!)
		const seen = new Set<string>()
		const mine = tiles.filter((x) => !seen.has(x.key) && seen.add(x.key))
		const fill = data.charts.map(albumTile).filter((x) => !seen.has(x.key))
		// almeno quattro, e in numero pari: la griglia e' a due colonne
		const out = mine.length >= 4 ? mine.slice(0, 8) : [...mine, ...fill].slice(0, 8)
		return out.length % 2 && fill.length ? [...out, fill.find((x) => !out.includes(x))!].filter(Boolean) : out
	})
	// "Ascoltati di recente": prima quello suonato qui, poi gli ascolti del server
	const recentCards = $derived.by(() => {
		const seen = new Set<string>()
		const local = recents.items.filter((r) => r.kind !== 'liked').map((r) => ({ key: r.kind + r.id, id: r.id, kind: r.kind, title: r.title, subtitle: r.kind === 'artist' ? t('Artista') : r.kind === 'playlist' ? t('Playlist') : (r.subtitle ?? ''), cover: r.cover }))
		const server = data.recent.map((a) => ({ key: 'album' + a.id, id: a.id, kind: 'album' as const, title: a.name, subtitle: a.artist ?? '', cover: a.coverArt }))
		return [...local, ...server].filter((x) => !seen.has(x.key) && seen.add(x.key)).slice(0, 12)
	})
	const shownQuick = $derived(quick.filter((x) => show(kindOf(x.route))))
	const shownRecent = $derived(recentCards.filter((c) => show(c.kind === 'liked' ? 'playlist' : c.kind)))
	// una pillola senza niente sotto: una riga invece della pagina vuota
	const shelves = $derived(kind === 'playlist' ? [data.mixes.daylist ? [data.mixes.daylist] : [], data.mixes.forYou, data.mixes.blends, data.mixes.repeat, data.mixes.charts, data.mixes.daily, data.mixes.artist, data.mixes.genre] : kind === 'album' ? [data.forYou, data.frequent, data.charts, data.genres] : [data.because, data.artists])
	const nothing = $derived(kind !== 'all' && !shownQuick.length && !shownRecent.length && !shelves.some((x) => x.length))
	const albumMenu = (a: Album, e?: MouseEvent) => handleCollectionMenu(e, { kind: 'album', value: a })
	const playAlbum = async (a: Album) => player.playAll((await getAlbum(a.id)).song ?? [], { kind: 'album', title: a.name, id: a.id })

	function handleTileMenu(e: MouseEvent, tile: Tile) {
		e.preventDefault()
		if (tile.liked) return handleCollectionMenu(e, { kind: 'liked' })
		if (tile.album) return handleCollectionMenu(e, { kind: 'album', value: tile.album })
		if (tile.route.name === 'playlist' && 'id' in tile.route) {
			const id = tile.route.id
			const p = library.playlists.find((x) => x.id === id) ?? ({ id, name: tile.title, coverArt: tile.cover } as Playlist)
			return handleCollectionMenu(e, { kind: 'playlist', value: p })
		}
		if (tile.route.name === 'artist' && 'id' in tile.route) {
			return handleCollectionMenu(e, { kind: 'artist', value: { id: tile.route.id, name: tile.title, artistImageUrl: tile.cover } as Artist })
		}
		if (tile.route.name === 'album' && 'id' in tile.route) {
			return handleCollectionMenu(e, { kind: 'album', value: { id: tile.route.id, name: tile.title, coverArt: tile.cover } as Album })
		}
	}
</script>

{#snippet mixShelf(title: string, mixes: MixCard[], onall?: () => void)}
	{#if mixes.length && show('playlist')}
		<section>
			<SectionHeader {title} {onall} />
			<Shelf items={mixes}>
				{#snippet card(m)}
					<Card cover={m.coverArt} title={mixTitle(m)} subtitle={mixSubtitle(m)} band={mixBand(m)} onclick={() => go({ name: 'playlist', id: m.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'playlist', value: { id: m.id, name: mixTitle(m), coverArt: m.coverArt } as Playlist })} />
				{/snippet}
			</Shelf>
		</section>
	{/if}
{/snippet}

{#snippet albumShelf(title: string, albums: Album[], type?: string)}
	{#if show('album')}
	<section>
		<SectionHeader {title} onall={type ? () => go({ name: 'albums', id: type, title }) : undefined} />
		<Shelf items={albums}>
			{#snippet card(a)}
				<Card cover={a.coverArt} title={a.name} subtitle={a.artist} onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => albumMenu(a, e)} onplay={() => playAlbum(a)} />
			{/snippet}
		</Shelf>
	</section>
	{/if}
{/snippet}

<div class="top" style:--bg="rgb(18 18 18 / {Math.min(1, scrollY / 60)})">
	<button class="me press" onclick={openMenu} aria-label={t('Profilo e impostazioni')}><Avatar name={me.name} avatar={me.avatar} size={32} /></button>
	<div class="chips">
		{#each KINDS as [value, label], i (value)}
			<Chip selected={kind === value} onclick={() => (kind = value)}>{label}</Chip>
			<!-- like Spotify in its weeks: a "Wrapped" pill right after "All", where Wrapped stays once seen -->
			{#if i === 0 && wrapped.data}<button class="wrapped-pill press-soft" class:selected={kind === 'wrapped'} aria-pressed={kind === 'wrapped'} onclick={() => (kind = 'wrapped')}>Wrapped</button>{/if}
		{/each}
	</div>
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
		{#if nothing}
			<p class="none">{t('Ancora niente qui')}<span>{t('Ascolta qualcosa e lo ritroverai qui.')}</span></p>
		{/if}
		<!-- Wrapped in its weeks, like Spotify's card on the Home (owner 12/12/2026): on "All" until it is
		     opened, then only under the "Wrapped" pill with its shortcuts -->
		{#if kind === 'wrapped' && wrapped.data}
			<div class="quick">
				<button class="tile press-soft" onclick={openWrapped}><div class="art wr"><i class="blob b1"></i><i class="blob b3"></i></div><span>{t('Il tuo Wrapped')}</span></button>
				<button class="tile press-soft" onclick={topSongs}><div class="art wr alt"><i class="blob b2"></i><i class="blob b1"></i></div><span>{t('I tuoi brani top {0}', wrapped.data.year)}</span></button>
				<button class="tile press-soft" onclick={() => go({ name: 'playlist', id: 'mx-top-global' })}><div class="art wr pink"><i class="blob b3"></i><i class="blob b2"></i></div><span>{t('Top 50 - {0}', 'Global')}</span></button>
			</div>
		{/if}
		{#if (kind === 'all' && (wrapped.building || (wrapped.data && !wrapped.data.seen))) || (kind === 'wrapped' && wrapped.data)}
			<section class="wrapped-card">
				<span class="blob b1" aria-hidden="true"></span><span class="blob b2" aria-hidden="true"></span><span class="blob b3" aria-hidden="true"></span>
				<h2>{t('Il tuo Wrapped {0}', wrapped.data?.year ?? new Date().getFullYear())}</h2>
				<p>{wrapped.data ? t('Tuffati nel tuo anno di ascolti.') : t('Stiamo preparando il tuo Wrapped…')}</p>
				{#if wrapped.data}<button class="go press" onclick={openWrapped}>{t('Andiamo')}</button>{/if}
			</section>
		{/if}
		{#if shownQuick.length}
			<div class="quick">
				{#each shownQuick as tile (tile.key)}
					<button class="tile press-soft" onclick={() => go(tile.route)} oncontextmenu={(e) => handleTileMenu(e, tile)}>
						{#if tile.liked}<div class="art liked"><Icon name="heart-fill" size={20} /></div>
						{:else}<div class="art"><Cover id={tile.cover} size={120} round={tile.round} /></div>{/if}
						<span>{tile.title}</span>
					</button>
				{/each}
			</div>
		{/if}
		<!-- The order of Spotify's Home (owner 12/10/2026): made for you, jump back in, recently played, the
		     mixes, more like an artist, recommendations, favourite artists, and only then charts and trends. -->
		{@render mixShelf(t('Fatti per te'), [...(data.mixes.daylist ? [data.mixes.daylist] : []), ...data.mixes.forYou, ...data.mixes.blends, ...data.mixes.repeat, ...data.mixes.daily])}
		{#if data.frequent.length}{@render albumShelf(t('Torna ad ascoltare'), data.frequent, 'frequent')}{/if}
		{#if shownRecent.length}
			<section>
				<SectionHeader title={t('Ascoltati di recente')} onall={() => go({ name: 'history' })} />
				<Shelf items={shownRecent}>
					{#snippet card(c)}
						<Card cover={c.cover} title={c.title} subtitle={c.subtitle} round={c.kind === 'artist'} onclick={() => go(c.kind === 'artist' ? { name: 'artist', id: c.id } : c.kind === 'playlist' ? { name: 'playlist', id: c.id } : { name: 'album', id: c.id })} onmenu={(e) => handleCollectionMenu(e, c.kind === 'artist' ? { kind: 'artist', value: { id: c.id, name: c.title, artistImageUrl: c.cover } as Artist } : c.kind === 'playlist' ? { kind: 'playlist', value: { id: c.id, name: c.title, coverArt: c.cover } as Playlist } : { kind: 'album', value: { id: c.id, name: c.title, coverArt: c.cover } as Album })} />
					{/snippet}
				</Shelf>
			</section>
		{/if}
		{@render mixShelf(t('Mix dei tuoi artisti'), data.mixes.artist)}
		{@render mixShelf(t('Mix per genere'), data.mixes.genre)}
		{#each show('artist') ? data.because : [] as b (b.artist.id)}
			<section>
				<SectionHeader title={t('Se ti piace {0}', b.artist.name)} />
				<Shelf items={b.artists}>
					{#snippet card(a)}
						<Card src={a.artistImageUrl} cover={a.artistImageUrl ? undefined : a.id} title={a.name} subtitle={t('Artista')} round onclick={() => go({ name: 'artist', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'artist', value: a })} />
					{/snippet}
				</Shelf>
			</section>
		{/each}
		{#if data.forYou.length}{@render albumShelf(t('Consigliati per te'), data.forYou as Album[])}{/if}
		{#if data.artists.length && show('artist')}
			<section>
				<SectionHeader title={t('I tuoi artisti preferiti')} />
				<Shelf items={data.artists}>
					{#snippet card(a)}
						<Card src={a.artistImageUrl} cover={a.artistImageUrl ? undefined : a.id} title={a.name} subtitle={t('Artista')} round onclick={() => go({ name: 'artist', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'artist', value: a })} />
					{/snippet}
				</Shelf>
			</section>
		{/if}
		{@render mixShelf(t('Classifiche'), data.mixes.charts.filter((m) => m.featured), () => go({ name: 'albums', id: CHARTS, title: t('Classifiche') }))}
		{#if data.charts.length}{@render albumShelf(t('Di tendenza'), data.charts)}{/if}
		{#each show('album') ? data.genres : [] as g (g.genre)}
			<section>
				<SectionHeader title={t('Il meglio di {0}', g.genre)} onall={() => go({ name: 'genre', id: g.genre })} />
				<Shelf items={g.albums}>
					{#snippet card(a)}
						<Card cover={a.coverArt} title={a.name} subtitle={a.artist} onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => albumMenu(a, e)} onplay={() => playAlbum(a)} />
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
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; min-width: 0; }
	.chips::-webkit-scrollbar { display: none; }
	.page { padding-top: 8px; }
	.quick { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 0 var(--pad); margin-bottom: var(--section); }
	.tile { display: flex; align-items: center; gap: 8px; height: 52px; border-radius: 4px; background: rgb(255 255 255 / 0.1); overflow: hidden; text-align: left; padding-right: 8px; }
	.tile .art { width: 52px; flex: none; }
	.tile .liked { aspect-ratio: 1; display: grid; place-items: center; background: linear-gradient(135deg, #450af5, #8e8ee5 60%, #c4efd9); }
	.tile span { font-size: 13px; font-weight: 700; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	section { margin-bottom: var(--section); }
	.offline { padding: 0; }
	.offline h2 { font-size: 18px; font-weight: 700; padding: 0 var(--pad); }
	.offline > p { font-size: 13px; color: var(--text-2); padding: 4px var(--pad) 14px; }
	.none { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px var(--pad); color: var(--text-2); text-align: center; }
	.none span { font-size: 13px; }
	@container (min-width: 820px) { .quick { grid-template-columns: repeat(4, 1fr); } }
	/* Spotify-like aurora: blurred colour blobs drifting under a dark veil, white text on top */
	.wrapped-card { position: relative; isolation: isolate; overflow: hidden; margin: 4px var(--pad) 20px; padding: 34px 20px 26px; border-radius: 12px; text-align: center; background: #14111f; }
	.wrapped-card::after { content: ''; position: absolute; inset: 0; z-index: -1; background: radial-gradient(ellipse at center, rgb(0 0 0 / 0.45), rgb(0 0 0 / 0.15) 70%); }
	.blob { position: absolute; z-index: -2; width: 60%; aspect-ratio: 1; border-radius: 50%; filter: blur(48px); opacity: 0.85; will-change: transform; }
	.b1 { background: #5b4bff; left: -10%; top: -40%; animation: drift1 14s ease-in-out infinite alternate; }
	.b2 { background: #c6f04a; right: -15%; bottom: -55%; opacity: 0.6; animation: drift2 17s ease-in-out infinite alternate; }
	.b3 { background: #ff4fa3; left: 35%; top: 10%; width: 40%; opacity: 0.55; animation: drift3 12s ease-in-out infinite alternate; }
	@keyframes drift1 { to { transform: translate(45%, 35%) scale(1.15); } }
	@keyframes drift2 { to { transform: translate(-50%, -30%) scale(0.9); } }
	@keyframes drift3 { to { transform: translate(-60%, 25%) scale(1.3); } }
	@media (prefers-reduced-motion: reduce) { .blob { animation: none; } }
	.wrapped-pill { flex: none; font-size: 13px; font-weight: 700; padding: 8px 13px; border-radius: 999px; color: #14111f; background: linear-gradient(100deg, #a6a0ff, #f4c06b, #c6f04a, #a6a0ff) 0 0 / 300% 100%; animation: sheen 6s linear infinite; }
	.wrapped-pill.selected { box-shadow: 0 0 0 2px #fff inset; }
	@keyframes sheen { to { background-position: 300% 0; } }
	.art.wr { position: relative; align-self: stretch; overflow: hidden; isolation: isolate; background: #14111f; }
	.art.wr .blob { width: 90%; filter: blur(10px); }
	.art.wr.alt { background: #1d2b12; }
	.art.wr.pink { background: #2a1020; }
	@media (prefers-reduced-motion: reduce) { .wrapped-pill { animation: none; } }
	.wrapped-card h2 { margin: 0; font-family: 'Unbounded', sans-serif; font-weight: 800; font-size: 24px; color: #fff; letter-spacing: -0.02em; text-shadow: 0 2px 16px rgb(0 0 0 / 0.35); }
	.wrapped-card p { margin: 6px 0 16px; color: #fff; font-size: 14px; text-shadow: 0 1px 8px rgb(0 0 0 / 0.4); }
	.wrapped-card .go { padding: 10px 22px; border-radius: 999px; background: #fff; color: #000; font-weight: 800; }
</style>
