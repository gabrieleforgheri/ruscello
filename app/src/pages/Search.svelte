<script lang="ts" module>
	import type { Album, Artist, Song } from '../lib/subsonic.ts'
	import { player as audio } from '../lib/player.svelte.ts'
	import { go as goTo } from '../lib/router.svelte.ts'

	/** Quello che si cerca: sul computer lo scrive il campo in alto (DesktopTop). */
	export const query = $state({ q: '' })

	/* Le ricerche recenti: qui sotto il campo del telefono, nella tendina del
	 * campo in alto sul computer. */
	export type Recent = { kind: 'song'; value: Song } | { kind: 'album'; value: Album } | { kind: 'artist'; value: Artist }
	const RECENTS = 'yg-music:ricerche'
	export const searchRecents = $state<{ items: Recent[] }>({ items: JSON.parse(localStorage.getItem(RECENTS) ?? '[]') })
	export function remember(item: Recent) {
		searchRecents.items = [item, ...searchRecents.items.filter((r) => r.value.id !== item.value.id)].slice(0, 20)
		localStorage.setItem(RECENTS, JSON.stringify(searchRecents.items))
	}
	export function forget(id?: string) {
		searchRecents.items = id ? searchRecents.items.filter((r) => r.value.id !== id) : []
		localStorage.setItem(RECENTS, JSON.stringify(searchRecents.items))
	}
	export function openRecent(item: Recent) {
		remember(item)
		if (item.kind === 'song') audio.playList([item.value], 0, { kind: 'search', title: item.value.title })
		else goTo({ name: item.kind, id: item.value.id })
	}
</script>

<script lang="ts">
	import { getGenres, search, type Genre, type SearchResult } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { settings } from '../lib/settings.svelte.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { layout } from '../lib/layout.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { norm } from '../lib/sorting.ts'
	import { findMixes, mixBand, mixTitle } from '../lib/mixes.ts'
	import type { Playlist } from '../lib/subsonic.ts'
	import SongRow from '../components/SongRow.svelte'
	import Cover from '../components/Cover.svelte'
	import Chip from '../components/Chip.svelte'
	import Icon from '../components/Icon.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import SongActions from '../components/SongActions.svelte'
	import Failed from '../components/Failed.svelte'
	import { handleCollectionMenu, openSongMenu, openCollectionMenu } from '../lib/menus.ts'

	/* Cerca (SearchView.swift): a riposo i generi da sfogliare; toccando il
	 * campo si passa alla ricerca, con le ricerche recenti finche' non si
	 * scrive e poi i risultati mentre si digita, filtrabili per tipo. */
	let { scrollY, active }: { scrollY: number; active: boolean } = $props()

	const recents = $derived(searchRecents.items)
	let searching = $state(false)
	let scope = $state<'all' | 'song' | 'artist' | 'album' | 'playlist'>('all')
	let result = $state<SearchResult>()
	const sel = new Selection(() => result?.song ?? [])
	let loading = $state(false)
	// ricerca non riuscita (senza rete): prima restava la rotellina per sempre
	let failed = $state(false)
	let attempt = $state(0)
	let genres = $state<Genre[]>([])
	let input = $state<HTMLInputElement>()
	let timer: ReturnType<typeof setTimeout>

	getGenres().then((g) => (genres = g.toSorted((a, b) => (b.songCount ?? 0) - (a.songCount ?? 0)))).catch(() => {})

	$effect(() => {
		const text = query.q.trim()
		void attempt
		clearTimeout(timer)
		failed = false
		if (!text) {
			result = undefined
			return
		}
		loading = true
		// un attimo di pausa fra una lettera e l'altra: niente richiesta per ogni tasto.
		// 400 ms by default, not 250: on a phone the gap between letters often
		// passed 250, and every half-typed word cost Deezer up to twenty calls.
		// A server setting (searchTypingMs), sent with /app/api/io
		timer = setTimeout(async () => {
			const r = await search(text, 20).catch(() => undefined)
			if (text === query.q.trim()) {
				result = r
				failed = !r
				loading = false
			}
		}, me.searchTypingMs)
	})

	// toccato un risultato la tastiera si chiude (su iPhone un bottone non toglie il fuoco al campo)
	const unfocus = () => (document.activeElement as HTMLElement | null)?.blur()
	const open = (item: Recent) => (unfocus(), openRecent(item))
	// Riproduci dopo, Aggiungi alla coda e il resto: il menu del brano, dell'album o dell'artista
	const menu = (item: Recent, e?: MouseEvent) => {
		unfocus()
		if (e && layout.desktop) {
			if (item.kind === 'song') return openSongMenu(e, item.value)
			return openCollectionMenu(e, item)
		}
		item.kind === 'song' ? openSheet(SongActions, { song: item.value }) : openSheet(CollectionActions, { target: item })
	}

	function start() {
		searching = true
		requestAnimationFrame(() => input?.focus())
	}
	function cancel() {
		searching = false
		query.q = ''
		input?.blur()
	}

	/* Il risultato principale: l'artista se il nome coincide, altrimenti il primo brano. */
	const top = $derived.by((): Recent | undefined => {
		if (!result) return
		const low = query.q.trim().toLowerCase()
		const artist = result.artist.find((a) => a.name.toLowerCase() === low)
		if (artist) return { kind: 'artist', value: artist }
		const album = result.album.find((a) => a.name.toLowerCase() === low)
		if (album) return { kind: 'album', value: album }
		if (result.song[0]) return { kind: 'song', value: result.song[0] }
		if (result.artist[0]) return { kind: 'artist', value: result.artist[0] }
	})
	/* The mixes made for the user that the query names ("top 50 italia", "daily mix"): among the
	 * playlists, and the main result when the query is their name (findMixes). */
	const mixes = $derived(findMixes(library.made, query.q))
	/* Like Spotify, playlists apart from albums: Deezer's from `playlist` (and any "dp-"
	 * among the albums, where other Subsonic clients see them), the user's own first, then the mixes. */
	const albums = $derived(result?.album.filter((a) => !a.id.startsWith('dp-')) ?? [])
	const playlists = $derived.by((): (Album | Playlist)[] => {
		if (!result) return []
		const q = norm(query.q.trim())
		const mine = q ? library.playlists.filter((p) => !p.id.startsWith('dp-') && norm(p.name).includes(q)) : []
		const dz = [...result.playlist, ...result.album.filter((a) => a.id.startsWith('dp-'))]
		const made = mixes.list.map((m): Playlist => ({ id: m.id, name: mixTitle(m), coverArt: m.coverArt, owner: 'yG Music' }))
		return [...mine, ...made, ...dz.filter((a, i) => dz.findIndex((x) => x.id === a.id) === i)]
	})
	const context = $derived({ kind: 'search' as const, title: t('"{0}" nella ricerca', query.q.trim()) })
	const TINTS = ['#dc148c', '#006450', '#8400e7', '#1e3264', '#e8115b', '#148a08', '#bc5900', '#e1118c', '#608108', '#477d95', '#ba5d07', '#7358ff']
</script>

{#snippet line(item: Recent, removable: boolean)}
	<div class="line" oncontextmenu={(e) => (e.preventDefault(), menu(item, e))} role="presentation">
		<!-- un brano e' una riga brano vera: si scorre per metterlo in coda -->
		{#if item.kind === 'song'}<div class="song"><SongRow song={item.value} onplay={() => open(item)} /></div>
		{:else}
		<button class="open" onclick={() => open(item)}>
			<div class="art" class:round={item.kind === 'artist'}>
				<Cover id={item.kind === 'artist' ? (item.value.artistImageUrl ? undefined : item.value.id) : item.value.coverArt} src={item.kind === 'artist' ? item.value.artistImageUrl : undefined} size={120} round={item.kind === 'artist'} placeholder={item.kind === 'artist' ? 'artist' : 'note'} />
			</div>
			<div class="text">
				<p class="ellipsis">{item.value.name}</p>
				<p class="sub ellipsis">
					{item.kind === 'artist' ? t('Artista') : t('Album • {0}', item.value.artist ?? '')}
				</p>
			</div>
		</button>
		<button class="dots" onclick={(e) => menu(item, e)} aria-label={t('Altre opzioni per {0}', item.value.name)}><Icon name="more" size={18} /></button>
		{/if}
		{#if removable}
			<button class="x" onclick={() => forget(item.value.id)} aria-label={t('Rimuovi {0} dalle ricerche recenti', item.kind === 'song' ? item.value.title : item.value.name)}><Icon name="close" size={16} /></button>
		{/if}
	</div>
{/snippet}

{#snippet browse()}
	{#if genres.length}
		<h2>{t('Sfoglia tutto')}</h2>
		<div class="genres">
			{#each genres as g, i (g.value)}
				<button class="genre press-soft" style:background={TINTS[i % TINTS.length]} onclick={() => go({ name: 'genre', id: g.value })}>{g.value}</button>
			{/each}
		</div>
	{/if}
{/snippet}

<!-- sul computer il campo e' nella barra in alto: qui solo recenti, generi e risultati -->
{#if !searching && !layout.desktop}
	<div class="rest">
		<h1 style:padding-top="calc(var(--safe-top) + 14px)">{t('Cerca')}</h1>
		<div class="sticky">
			<button class="fake" onclick={start}><Icon name="search" size={20} weight={2.4} />{t('Cosa vuoi ascoltare?')}</button>
		</div>
		{@render browse()}
	</div>
{:else}
	<div class="active">
		{#if !layout.desktop}<div class="bar">
			<label class="field">
				<Icon name="search" size={18} weight={2.4} />
				<input bind:this={input} bind:value={query.q} placeholder={t('Cosa vuoi ascoltare?')} type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" onkeydown={(e) => e.key === 'Enter' && input?.blur()} />
				{#if query.q}<button class="clear" onclick={() => ((query.q = ''), input?.focus())} aria-label={t('Cancella')}><Icon name="close" size={14} weight={2.6} /></button>{/if}
			</label>
			<button class="cancel" onclick={cancel}>{t('Annulla')}</button>
		</div>{/if}
		{#if !query.q.trim()}
			{#if recents.length && !layout.desktop}
				<div class="recent-head">
					<h2>{t('Ricerche recenti')}</h2>
					<button onclick={() => forget()}>{t('Cancella')}</button>
				</div>
				{#each recents as item (item.value.id)}{@render line(item, true)}{/each}
			{:else if !layout.desktop}
				<div class="empty">
					<p class="title">{t('Ascolta quello che ti piace')}</p>
					<p>{t('Cerca artisti, brani e album.')}</p>
				</div>
			{/if}
			{#if layout.desktop}{@render browse()}{/if}
		{:else}
			<div class="chips">
				{#each [['all', t('Tutti')], ['song', t('Brani')], ['artist', t('Artisti')], ['album', t('Album')], ['playlist', t('Playlist')]] as [value, label]}
					<Chip selected={scope === value} onclick={() => (scope = value as typeof scope)}>{label}</Chip>
				{/each}
			</div>
			{#if failed}
				<Failed onretry={() => attempt++} />
			{:else if result && !result.song.length && !result.album.length && !result.artist.length && !playlists.length && !loading}
				<div class="empty">
					<p class="title">{t('Nessun risultato per "{0}"', query.q.trim())}</p>
					<p>{t('Controlla di averlo scritto bene, o prova con meno parole.')}</p>
				</div>
			{:else if result}
				{#if scope === 'all' && mixes.top}
					{@const m = mixes.top}
					<h2 class="section">{t('Risultato principale')}</h2>
					<div class="top-card">
						<button class="top-open press-soft" onclick={() => (unfocus(), go({ name: 'playlist', id: m.id }))} oncontextmenu={(e) => (e.preventDefault(), unfocus(), handleCollectionMenu(e, { kind: 'playlist', value: { id: m.id, name: mixTitle(m), coverArt: m.coverArt } as Playlist }))}>
							<div class="top-art"><Cover id={m.coverArt} size={200} band={mixBand(m)} /></div>
							<p class="top-title ellipsis">{mixTitle(m)}</p>
							<p class="sub">{t('Playlist • {0}', 'yG Music')}</p>
						</button>
					</div>
				{:else if scope === 'all' && top}
					<h2 class="section">{t('Risultato principale')}</h2>
					<div class="top-card">
						<button class="top-open press-soft" onclick={() => open(top)} oncontextmenu={(e) => (e.preventDefault(), unfocus(), menu(top, e))}>
							<div class="top-art" class:round={top.kind === 'artist'}>
								<Cover id={top.kind === 'artist' ? (top.value.artistImageUrl ? undefined : top.value.id) : top.value.coverArt} src={top.kind === 'artist' ? top.value.artistImageUrl : undefined} size={200} round={top.kind === 'artist'} />
							</div>
							<p class="top-title ellipsis">{top.kind === 'song' ? top.value.title : top.value.name}</p>
							<p class="sub">{top.kind === 'artist' ? t('Artista') : top.kind === 'album' ? t('Album • {0}', top.value.artist ?? '') : t('Brano • {0}', top.value.artist ?? '')}</p>
						</button>
						{#if top.kind === 'song'}
							<span class="top-play"><PlayButton size={46} playing={player.current?.id === top.value.id && player.playing} onclick={() => (unfocus(), player.current?.id === top.value.id ? player.toggle() : open(top))} /></span>
						{/if}
					</div>
				{/if}
				{#if (scope === 'all' || scope === 'song') && result.song.length}
					{#if scope === 'all'}<h2 class="section">{t('Brani')}</h2>{/if}
					{#each scope === 'all' ? result.song.slice(0, 4) : result.song as song, i (song.id)}
						<SongRow {song} onplay={() => (unfocus(), remember({ kind: 'song', value: song }), settings.autoplay ? player.playList([song], 0, context) : player.playList(result!.song, i, context))} select={sel.row(i)} match={song.lyricsMatch} />
					{/each}
				{/if}
				{#if (scope === 'all' || scope === 'artist') && result.artist.length}
					{#if scope === 'all'}<h2 class="section">{t('Artisti')}</h2>{/if}
					{#each scope === 'all' ? result.artist.slice(0, 3) : result.artist as a (a.id)}
						{@render line({ kind: 'artist', value: a }, false)}
					{/each}
				{/if}
				{#if (scope === 'all' || scope === 'album') && albums.length}
					{#if scope === 'all'}<h2 class="section">{t('Album')}</h2>{/if}
					{#each scope === 'all' ? albums.slice(0, 4) : albums as a (a.id)}
						{@render line({ kind: 'album', value: a }, false)}
					{/each}
				{/if}
				{#if (scope === 'all' || scope === 'playlist') && playlists.length}
					{#if scope === 'all'}<h2 class="section">{t('Playlist')}</h2>{/if}
					{#each scope === 'all' ? playlists.slice(0, 4) : playlists as p (p.id)}
						<div class="line">
							<button class="open" onclick={() => (unfocus(), go({ name: 'playlist', id: p.id }))} oncontextmenu={(e) => (e.preventDefault(), unfocus(), handleCollectionMenu(e, { kind: 'playlist', value: { id: p.id, name: p.name, coverArt: p.coverArt } as Playlist }))}>
								<div class="art"><Cover id={p.coverArt} size={120} placeholder="playlist" /></div>
								<div class="text">
									<p class="ellipsis">{p.name}</p>
									<p class="sub ellipsis">{t('Playlist • {0}', p.id.startsWith('dp-') ? 'Deezer' : ('owner' in p && p.owner) || me.name)}</p>
								</div>
							</button>
						</div>
					{/each}
				{/if}
			{:else}
				<div class="loading"><span class="spinner"></span></div>
			{/if}
		{/if}
	</div>
{/if}

<style>
	h1 { font-size: 22px; font-weight: 700; padding: 0 var(--pad) 12px; }
	.sticky { position: sticky; top: 0; z-index: 5; background: var(--base); padding: calc(var(--safe-top) * 0) var(--pad) 12px; }
	.fake { width: 100%; height: 44px; border-radius: 6px; background: #fff; color: #121212; display: flex; align-items: center; gap: 10px; padding: 0 12px; font-size: 15px; font-weight: 600; }
	h2 { font-size: 16px; font-weight: 700; padding: 12px var(--pad) 12px; }
	.genres { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; padding: 0 var(--pad); }
	.genre { height: 100px; border-radius: 6px; padding: 12px; text-align: left; font-size: 16px; font-weight: 700; display: flex; align-items: flex-start; overflow: hidden; word-break: break-word; }
	.active { padding-top: var(--safe-top); }
	:global(html.desktop) .active { padding-top: 16px; }
	.bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px; padding: 8px var(--pad); background: var(--base); padding-top: max(8px, var(--safe-top)); margin-top: calc(-1 * var(--safe-top)); }
	.field { flex: 1; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 10px; border-radius: 6px; background: var(--field); color: var(--text); }
	.field input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 16px; -webkit-user-select: text; user-select: text; }
	.field input::placeholder { color: var(--text-2); }
	.field input::-webkit-search-cancel-button { display: none; }
	.clear { color: var(--text-2); padding: 6px; }
	.cancel { font-size: 15px; font-weight: 600; }
	.chips { display: flex; gap: 8px; padding: 4px var(--pad) 12px; overflow-x: auto; scrollbar-width: none; }
	.recent-head { display: flex; align-items: center; justify-content: space-between; padding-right: var(--pad); }
	.recent-head h2 { font-size: 20px; }
	.recent-head button { font-size: 12px; color: var(--text-2); }
	.line { display: flex; align-items: center; }
	.song { flex: 1; min-width: 0; }
	.open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 7px var(--pad); text-align: left; }
	.art { width: 48px; flex: none; }
	.text { min-width: 0; font-size: 16px; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 2px; }
	.x, .dots { color: var(--text-2); padding: 12px 8px; }
	.line > :last-child { padding-right: var(--pad); }
	.section { font-size: 18px; padding-top: 16px; }
	.top-card { position: relative; margin: 0 var(--pad) 8px; border-radius: 8px; background: var(--surface); }
	.top-open { width: 100%; text-align: left; padding: 16px; }
	.top-art { width: 92px; margin-bottom: 16px; box-shadow: 0 6px 18px rgb(0 0 0 / 0.4); }
	.top-art.round { border-radius: 50%; }
	.top-title { font-size: 22px; font-weight: 700; }
	.top-play { position: absolute; right: 16px; bottom: 16px; }
	.empty { padding: 60px 32px; text-align: center; color: var(--text-2); font-size: 14px; }
	.empty .title { color: var(--text); font-size: 18px; font-weight: 700; margin-bottom: 6px; }
</style>
