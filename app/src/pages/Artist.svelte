<script lang="ts">
	import { getContext } from 'svelte'
	import { artistInfo, getArtist, releaseGroup, topSongs, type Album, type Artist, type Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { css, tintOf } from '../lib/color.ts'
	import { lang, t } from '../lib/i18n.ts'
	import { norm } from '../lib/sorting.ts'
	import { layout } from '../lib/layout.svelte.ts'
	import { handleCollectionMenu } from '../lib/menus.ts'
	import TopBar from '../components/TopBar.svelte'
	import SongRow from '../components/SongRow.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import Icon from '../components/Icon.svelte'
	import Shelf from '../components/Shelf.svelte'
	import Card from '../components/Card.svelte'
	import Cover from '../components/Cover.svelte'
	import SectionHeader from '../components/SectionHeader.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import Failed from '../components/Failed.svelte'
	import AboutCard, { type About } from '../components/AboutCard.svelte'

	/* La pagina di un artista (ArtistView.swift): foto grande col nome sopra,
	 * i popolari, la discografia divisa in album e singoli, gli artisti simili. */
	let { id, scrollY }: { id: string; scrollY: number } = $props()

	let artist = $state<Artist>()
	let photo = $state<string>()
	let top = $state<Song[]>([])
	let featured = $state<Song[]>([])
	const sel = new Selection(() => top)
	let similar = $state<Artist[]>([])
	let showAll = $state(false)
	let error = $state(false)
	let tint = $state('#3a3a3a')
	// ascoltatori mensili e ascolti dei brani, da Spotify (src/spotify.ts sul server),
	// with the artist's Spotify header, gallery and biography
	type Pick = { type: string; title: string; subtitle: string; comment?: string; cover?: string; image?: string }
	let stats = $state<About & { plays: Record<string, number>; header?: string; color?: string; pick?: Pick }>({ plays: {} })
	// il corpo aspetta popolari e ascolti (questi al massimo un secondo e mezzo):
	// prima i brani comparivano con "artista • album", gli album salivano e un
	// attimo dopo tutto cambiava forma
	let statsReady = $state(false)
	let topReady = $state(false)

	async function load() {
		error = false
		try {
			artist = await getArtist(id)
		} catch {
			error = true
			return
		}
		tintOf(id).then((c) => c && (tint = css(c)))
		// 50 songs: the first 10 are "Popular", the others by someone else feed "Appears on"
		topSongs(artist, 50).then((s) => ((top = s.slice(0, 10)), (featured = s))).catch(() => {}).finally(() => (topReady = true))
		fetch(`/app/api/artista/${encodeURIComponent(id)}/ascolti`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : undefined))
			.then((s) => s && (stats = s))
			.catch(() => {})
			.finally(() => (statsReady = true))
		setTimeout(() => (statsReady = true), 1500)
		artistInfo(id)
			.then((i) => {
				photo = i.largeImageUrl || artist?.artistImageUrl
				similar = i.similarArtist ?? []
			})
			.catch(() => (photo = artist?.artistImageUrl))
	}
	load()

	const albums = $derived((artist?.album ?? []).toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0)))
	const full = $derived(albums.filter((a) => releaseGroup(a) === 'album'))
	const singles = $derived(albums.filter((a) => releaseGroup(a) === 'single'))
	const compilations = $derived(albums.filter((a) => releaseGroup(a) === 'compilation'))
	// "Appears on", like Spotify: albums of others where this artist is on a popular song
	const appearsOn = $derived.by((): Album[] => {
		const own = new Set(albums.map((a) => a.id))
		const out = new Map<string, Album>()
		for (const s of featured) if (s.albumId && s.artistId !== id && !own.has(s.albumId) && !out.has(s.albumId)) out.set(s.albumId, { id: s.albumId, name: s.album ?? '', artist: s.artist, coverArt: s.coverArt })
		return [...out.values()]
	})
	const context = $derived({ kind: 'artist' as const, title: artist?.name ?? '', id })
	const followed = $derived(library.has(id))
	// Spotify's "Artist pick", only when it is something we can open: one of their releases or songs
	const picked = $derived.by(() => {
		const p = stats.pick
		if (!p) return
		const album = p.type === 'ALBUM' ? albums.find((a) => norm(a.name) === norm(p.title)) : undefined
		if (album) return { ...p, coverArt: album.coverArt, open: () => go({ name: 'album', id: album.id }) }
		const i = p.type === 'TRACK' ? top.findIndex((s) => norm(s.title) === norm(p.title)) : -1
		if (i >= 0) return { ...p, coverArt: top[i]!.coverArt, open: () => player.playList(top, i, context) }
	})
	const setTint = getContext<((c: string) => void) | undefined>('tinta-pagina')
	$effect(() => setTint?.(tint))
	// Spotify's header is a little taller on the computer
	const HEADER = $derived(layout.desktop ? 372 : 340)
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - HEADER * 0.62) / 60)))
	// tirando giu' in cima la foto si allunga invece di staccarsi
	const stretch = $derived(Math.max(0, -scrollY))
</script>

{#snippet albumShelf(title: string, list: Album[])}
	<section>
		<SectionHeader {title} onall={list.length > 6 ? () => go({ name: 'artist-albums', id }) : undefined} />
		<Shelf items={list.slice(0, 12)}>
			{#snippet card(a)}
				<Card cover={a.coverArt} title={a.name} subtitle={a.year ? String(a.year) : ''} onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'album', value: a })} />
			{/snippet}
		</Shelf>
	</section>
{/snippet}

<TopBar title={artist?.name ?? ''} {progress} {tint} backdrop />
{#if error}
	<Failed onretry={load} />
{:else}
	<header role="presentation" style:height="{HEADER}px" oncontextmenu={(e) => artist && (e.preventDefault(), handleCollectionMenu(e, { kind: 'artist', value: artist }, { onpage: true }))}>
		<div class="photo" style:background={tint} style:height="{HEADER + stretch}px" style:transform="translateY({-stretch + Math.max(0, scrollY) * 0.4}px)">
			<!-- after the Spotify answer (≤1.5 s): Deezer's photo first, then the header, flashed -->
			{#if statsReady && (stats.header ?? stats.avatar ?? photo)}<img src={stats.header ?? stats.avatar ?? photo} alt="" />{/if}
		</div>
		<div class="shade"></div>
		<div class="name">
			<h1>{artist?.name ?? ''}</h1>
			<!-- the whole number on the computer, short on the phone, like Spotify -->
			{#if stats.listeners}<p class="listeners">{t('{0} ascoltatori mensili', new Intl.NumberFormat(lang, layout.desktop ? {} : { notation: 'compact', maximumFractionDigits: 1 }).format(stats.listeners))}</p>{/if}
		</div>
	</header>
	{#snippet follow()}
		{#if artist}<button class="pill press-soft" class:on={followed} onclick={() => artist && library.toggle({ kind: 'artist', value: artist })}>{followed ? t('Segui già') : t('Segui')}</button>{/if}
	{/snippet}
	{#snippet more(size: number)}
		{#if artist}<button class="icon press" onclick={(e) => artist && handleCollectionMenu(e, { kind: 'artist', value: artist }, { onpage: true })} aria-label={t('Altre opzioni')}><Icon name="more" {size} /></button>{/if}
	{/snippet}
	{#snippet shuffle(size: number)}
		<button class="icon press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle(false)} aria-label={t('Riproduzione casuale')}><Icon name="shuffle" {size} /></button>
	{/snippet}
	{#snippet play(size: number)}
		<PlayButton {size} playing={player.isFrom(context) && player.playing} disabled={!topReady} onclick={() => player.playFrom(context, top)} />
	{/snippet}
	<!-- Spotify's order: on the computer play first, then shuffle, follow and more; on the phone play on the right -->
	<div class="below" style:--band={stats.color ?? tint}>
		<div class="actions">
			{#if layout.desktop}
				{@render play(56)}{@render shuffle(32)}{@render follow()}{@render more(28)}
			{:else}
				{@render follow()}{@render more(22)}{@render shuffle(24)}<span class="grow"></span>{@render play(52)}
			{/if}
		</div>
	</div>
	{#if topReady && statsReady}
	{#if top.length}
		<section class="popular">
			<h2>{t('Popolari')}</h2>
			{#each showAll ? top : top.slice(0, 5) as song, i (song.id)}
				<SongRow {song} look="ranked" rank={i + 1} plays={stats.plays[song.id] ?? 0} onplay={() => player.playList(top, i, context)} select={sel.row(i)} />
			{/each}
			{#if top.length > 5}
				<button class="more" onclick={() => (showAll = !showAll)}>{showAll ? t('Mostra meno') : t('Vedi altro')}</button>
			{/if}
		</section>
	{/if}
	{#if picked}
		<section>
			<SectionHeader title={t("Scelta dell'artista")} />
			<button class="pick press-soft" style:background-image={picked.image ? `linear-gradient(transparent 30%, rgb(0 0 0 / 0.7)), url("${picked.image}")` : undefined} onclick={picked.open}>
				{#if picked.comment}<span class="says">{#if stats.avatar}<img src={stats.avatar} alt="" />{/if}{picked.comment}</span>{/if}
				<span class="what">
					<span class="thumb"><Cover id={picked.coverArt} size={160} /></span>
					<span><b class="ellipsis">{picked.title}</b><span class="ellipsis">{picked.subtitle}</span></span>
				</span>
			</button>
		</section>
	{/if}
	{#if full.length}{@render albumShelf(t('Album'), full)}{/if}
	{#if singles.length}{@render albumShelf(t('Singoli e EP'), singles)}{/if}
	{#if compilations.length}{@render albumShelf(t('Compilation'), compilations)}{/if}
	{#if appearsOn.length}
		<section>
			<SectionHeader title={t('Appare in')} />
			<Shelf items={appearsOn.slice(0, 12)}>
				{#snippet card(a)}
					<Card cover={a.coverArt} title={a.name} subtitle={a.artist ?? ''} onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'album', value: a })} />
				{/snippet}
			</Shelf>
		</section>
	{/if}
	{#if similar.length}
		<section>
			<SectionHeader title={t('Ai fan piace anche')} />
			<Shelf items={similar}>
				{#snippet card(a)}
					<Card src={a.artistImageUrl} cover={a.artistImageUrl ? undefined : a.id} title={a.name} subtitle={t('Artista')} round onclick={() => go({ name: 'artist', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'artist', value: a })} />
				{/snippet}
			</Shelf>
		</section>
	{/if}
	{#if artist}<section><AboutCard name={artist.name} about={stats} /></section>{/if}
	{/if}
{/if}

<style>
	/* la foto scende piu' lenta della pagina (parallasse): senza il taglio in fondo
	   usciva dalla testata e si vedeva dietro ai tasti. In alto resta libera, per
	   allungarsi quando si tira giu' */
	header { position: relative; overflow: visible; clip-path: inset(-100vh 0 0 0); }
	.photo { position: absolute; left: 0; right: 0; top: 0; overflow: hidden; }
	.photo img { width: 100%; height: 100%; object-fit: cover; }
	.shade { position: absolute; inset: 0; background: linear-gradient(transparent 50%, rgb(18 18 18 / 0.4) 75%, var(--base)); }
	.name { position: absolute; left: var(--pad); right: var(--pad); bottom: 14px; }
	h1 { font-size: clamp(30px, 11vw, 48px); font-weight: 800; line-height: 1.02; letter-spacing: -0.02em; text-shadow: 0 2px 8px rgb(0 0 0 / 0.5); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.actions { position: relative; display: flex; align-items: center; gap: 18px; padding: 4px var(--pad) 20px; }
	.listeners { margin-top: 6px; font-size: 14px; text-shadow: 0 1px 6px rgb(0 0 0 / 0.5); }
	:global(html.desktop) h1 { font-size: clamp(48px, 6vw, 96px); }
	:global(html.desktop) .name { left: 24px; bottom: 24px; }
	:global(html.desktop) .listeners { margin-top: 12px; font-size: 16px; }
	.pill { font-size: 13px; font-weight: 700; padding: 7px 15px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.6); }
	.pill.on { border-color: rgb(255 255 255 / 0.3); }
	.icon { color: var(--text-2); display: grid; place-items: center; }
	.icon.on { color: var(--accent); }
	.grow { flex: 1; }
	:global(html.desktop) .actions { gap: 26px; padding: 24px 24px; }
	:global(html.desktop) .pill { font-size: 14px; padding: 6px 16px; }
	/* the band in the header's colour, fading into the page behind buttons and popular songs */
	.below { position: relative; }
	:global(html.desktop) .below::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 240px; pointer-events: none; background: linear-gradient(color-mix(in srgb, var(--band) 45%, var(--base)), var(--base)); }
	.pick { position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: 12px; width: min(345px, calc(100% - 2 * var(--pad))); aspect-ratio: 16 / 10; margin: 0 var(--pad); padding: 14px; border-radius: 8px; background: var(--surface-highlight) center / cover; text-align: left; }
	.says { align-self: flex-start; display: flex; align-items: center; gap: 8px; max-width: 100%; padding: 6px 12px 6px 6px; border-radius: 999px; background: #fff; color: #000; font-size: 13px; }
	.says img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; }
	.what { margin-top: auto; display: flex; align-items: center; gap: 12px; min-width: 0; }
	.what > span:last-child { min-width: 0; display: flex; flex-direction: column; font-size: 13px; color: var(--text-2); }
	.what b { font-size: 15px; color: var(--text); }
	.thumb { width: 56px; flex: none; }
	.popular h2 { font-size: 18px; font-weight: 700; padding: 0 var(--pad); margin-bottom: 6px; }
	.more { margin: 8px var(--pad) 0; font-size: 13px; font-weight: 700; color: var(--text-2); }
	section { position: relative; margin-bottom: var(--section); }
	.below + section { z-index: 1; }
</style>
