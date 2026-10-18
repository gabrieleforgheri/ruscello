<script lang="ts">
	import { getAlbum, getArtist, type Album } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { css, tintOf } from '../lib/color.ts'
	import { handleCollectionMenu } from '../lib/menus.ts'
	import { t, lang } from '../lib/i18n.ts'
	import { totalDuration } from '../lib/format.ts'
	import TopBar from '../components/TopBar.svelte'
	import Hero from '../components/Hero.svelte'
	import SongRow from '../components/SongRow.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import Icon from '../components/Icon.svelte'
	import DownloadButton from '../components/DownloadButton.svelte'
	import Cover from '../components/Cover.svelte'
	import Shelf from '../components/Shelf.svelte'
	import Card from '../components/Card.svelte'
	import SectionHeader from '../components/SectionHeader.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import Failed from '../components/Failed.svelte'

	/* La pagina di un album (AlbumView.swift). */
	let { id, song: linked, scrollY }: { id: string; song?: string; scrollY: number } = $props()
	let tracksEl = $state<HTMLElement>()

	let album = $state<Album>()
	let more = $state<Album[]>([])
	let error = $state(false)
	let tint = $state('#3a3a3a')

	async function load() {
		error = false
		try {
			album = await downloads.album(id) ?? await getAlbum(id)
		} catch {
			error = true
			return
		}
		tintOf(album.coverArt).then((c) => c && (tint = css(c)))
		if (album.artistId)
			getArtist(album.artistId)
				.then((a) => (more = (a.album ?? []).filter((x) => x.id !== id).sort((x, y) => (y.year ?? 0) - (x.year ?? 0)).slice(0, 10)))
				.catch(() => {})
	}
	load()

	const songs = $derived(album?.song ?? [])
	const sel = new Selection(() => songs, { list: () => ({ id, title: album?.name ?? '' }) })
	const context = $derived({ kind: 'album' as const, title: album?.name ?? '', id })
	const playingHere = $derived(player.isFrom(context) && player.playing)
	const saved = $derived(library.has(id))
	// from a shared song link: scroll to the song and highlight it, selected on the computer
	let shown = false
	$effect(() => {
		const i = songs.findIndex((s) => s.id === linked)
		const row = tracksEl?.children[i] as HTMLElement | undefined
		if (shown || !row) return
		shown = true
		sel.only(i)
		row.scrollIntoView({ block: 'center' })
		row.animate([{ background: 'rgb(255 255 255 / 0.18)' }, { background: 'transparent' }], { duration: 2400, easing: 'ease-out' })
	})
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 110) / 60)))
	// like Spotify's footer: the full release date, then the label
	const released = $derived.by(() => {
		const d = album?.releaseDate
		if (!d?.year || !d.month || !d.day) return ''
		return new Date(Date.UTC(d.year, d.month - 1, d.day)).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
	})
</script>

<TopBar title={album?.name ?? ''} {progress} {tint} />
{#if error}
	<Failed onretry={load} />
{:else}
	<Hero cover={album?.coverArt} title={album?.name} {tint} {scrollY} oncontextmenu={(e) => album && (e.preventDefault(), handleCollectionMenu(e, { kind: 'album', value: album }, { onpage: true }))}>
		<div class="info">
			<h1>{album?.name ?? ''}</h1>
			{#if album?.artist}
				<button class="artist" onclick={() => album?.artistId && go({ name: 'artist', id: album.artistId })}>
					<span class="avatar"><Cover id={album.artistId} size={60} round placeholder="artist" /></span>
					{album.artist}
				</button>
			{/if}
			<p class="meta">{t('Album')}{album?.year ? ` • ${album.year}` : ''}</p>
		</div>
	</Hero>
	<div class="actions">
		<button class="icon press" class:on={saved} onclick={() => album && library.toggle({ kind: 'album', value: album })} aria-label={saved ? t('Rimuovi dalla libreria') : t('Salva nella libreria')}>
			<Icon name={saved ? 'saved-circle' : 'add-circle'} size={26} weight={1.6} />
		</button>
		<DownloadButton {id} onclick={() => album && downloads.toggle({ kind: 'album', value: album }, songs)} />
		<button class="icon press" onclick={(e) => album && handleCollectionMenu(e, { kind: 'album', value: album }, { onpage: true })} aria-label={t("Altre opzioni per l'album")}>
			<Icon name="more" size={22} />
		</button>
		<span class="grow"></span>
		<button class="icon press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle(false)} aria-label={player.q.shuffle ? t('Disattiva riproduzione casuale') : t('Attiva riproduzione casuale')}>
			<Icon name="shuffle" size={24} />
		</button>
		<PlayButton playing={playingHere} disabled={!album} onclick={() => player.playFrom(context, songs)} />
	</div>
	<div class="tracks" bind:this={tracksEl}>
		{#each songs as song, i (song.id + i)}
			<SongRow {song} look="plain" save index={song.track ?? i + 1} onplay={() => player.playList(songs, i, context)} select={sel.row(i)} list={{ id, title: album?.name ?? '' }} />
		{:else}
			<div class="loading"><span class="spinner"></span></div>
		{/each}
	</div>
	{#if album?.song}
		{#if released}<p class="foot date">{released}</p>{/if}
		<p class="foot" class:tight={!!released}>{t('{0} brani, {1}', songs.length, totalDuration(album.duration ?? 0))}</p>
		{#if album.recordLabels?.length}<p class="foot label">{album.recordLabels.map((l) => l.name).join(', ')}</p>{/if}
	{/if}
	{#if more.length && album?.artist}
		<section>
			<SectionHeader title={t('Altro di {0}', album.artist)} />
			<Shelf items={more}>
				{#snippet card(a)}
					<Card cover={a.coverArt} title={a.name} subtitle={a.year ? String(a.year) : ''} onclick={() => go({ name: 'album', id: a.id })} onmenu={(e) => handleCollectionMenu(e, { kind: 'album', value: a })} />
				{/snippet}
			</Shelf>
		</section>
	{/if}
{/if}

<style>
	.info { position: relative; padding: 0 var(--pad) 12px; }
	h1 { font-size: 24px; font-weight: 700; line-height: 1.15; letter-spacing: -0.01em; }
	.artist { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 14px; font-weight: 700; }
	.avatar { width: 24px; }
	.meta { margin-top: 8px; font-size: 13px; color: var(--text-2); }
	.actions { position: relative; display: flex; align-items: center; gap: 20px; padding: 0 var(--pad) 16px; }
	.icon { color: var(--text-2); display: grid; place-items: center; }
	.icon.on { color: var(--accent); }
	.grow { flex: 1; }
	.tracks { position: relative; }
	.foot { padding: 20px var(--pad) 0; font-size: 13px; color: var(--text-2); }
	.foot.date { color: var(--text); font-size: 14px; }
	.foot.tight, .foot.label { padding-top: 4px; }
	.foot.label { font-size: 11px; }
	section { margin-top: 28px; }
</style>
