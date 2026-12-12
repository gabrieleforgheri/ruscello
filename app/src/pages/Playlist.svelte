<script lang="ts">
	import { untrack } from 'svelte'
	import { api, getPlaylist, type Playlist, type Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library, isOwn } from '../lib/library.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { css, tintOf } from '../lib/color.ts'
	import { arrange, type SongSort } from '../lib/sorting.ts'
	import { t, tn } from '../lib/i18n.ts'
	import { totalDuration } from '../lib/format.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import TopBar from '../components/TopBar.svelte'
	import Hero from '../components/Hero.svelte'
	import SongRow from '../components/SongRow.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import Icon from '../components/Icon.svelte'
	import FindBar from '../components/FindBar.svelte'
	import SortSheet from '../components/SortSheet.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'
	import PlaylistEdit from '../components/PlaylistEdit.svelte'
	import AddSongs from '../components/AddSongs.svelte'
	import Failed from '../components/Failed.svelte'
	import DownloadButton from '../components/DownloadButton.svelte'
	import { layout } from '../lib/layout.svelte.ts'
	import { handleCollectionMenu } from '../lib/menus.ts'
	import { getMix, getRecommended, isMix, leaveBlend, mixBand, type MixCard } from '../lib/mixes.ts'
	import { pagePicks } from '../lib/picks.svelte.ts'
	import { addSuggestion, hideSuggestion, interleave } from '../lib/smart.ts'
	import { Selection, dragged } from '../lib/selection.svelte.ts'
	import { moveMany } from '../lib/selection.ts'

	/* La pagina di una playlist (PlaylistView.swift). Le proprie si
	 * modificano; quelle di Deezer ("dp-") e i mix della Home ("mx-", rifatti
	 * ogni giorno dal server) si ascoltano e si salvano. */
	let { id, key, scrollY }: { id: string; key?: string; scrollY: number } = $props()

	let playlist = $state<Playlist>()
	let mix = $state<MixCard>()
	let error = $state(false)
	let tint = $state('#3a3a3a')
	let filter = $state('')
	// sul computer la ricerca e' una lente accanto all'ordine, come Spotify: si apre al clic
	let finding = $state(false)
	let sort = $state<SongSort>((localStorage.getItem('yg-music:ordine-playlist') as SongSort) || 'custom')

	async function load() {
		error = false
		try {
			if (isMix(id)) {
				const m = await getMix(id)
				playlist = m
				mix = m.mix
			} else playlist = (await downloads.playlist(id)) ?? (await getPlaylist(id, key))
		} catch {
			error = true
			return
		}
		tintOf(playlist.coverArt).then((c) => c && (tint = css(c)))
	}
	load()

	const own = $derived(isOwn({ id, owner: playlist?.owner }))
	// another user's playlist (public, or from a share link): read-only, nothing to save
	const theirs = $derived(!own && !id.startsWith('dp-') && !isMix(id))
	const songs = $derived(playlist?.entry ?? [])
	// la ricerca sceglie da dove partire, non cosa suonare: in coda va tutta la playlist, come Spotify
	const all = $derived(arrange(songs, sort, ''))
	const shown = $derived(filter ? arrange(songs, sort, filter) : all)
	const play = (at: number) => player.playList(all.map((x) => x.song), all.findIndex((x) => x.index === at), context)
	const context = $derived({ kind: 'playlist' as const, title: playlist?.name ?? '', id })
	const saved = $derived(library.has(id))
	// lo Smart Shuffle vale da 15 brani, non sui mix (come player.smartOk)
	const smartOk = $derived(!isMix(id) && songs.length >= 15)
	/** I consigli dello Smart Shuffle in mezzo alle righe, come Spotify (smart.ts). */
	const pickId = $derived(smartOk ? context.id : undefined)
	const picks = pagePicks(() => pickId)
	const rows = $derived(filter ? shown.map((row) => ({ pick: false as const, row })) : interleave(shown, picks.songs))
	async function addPick(song: Song) {
		const more = await addSuggestion(song, context)
		if (!more) return
		const i = picks.songs.findIndex((s) => s.id === song.id)
		picks.songs = [...picks.songs.slice(0, i), ...more, ...picks.songs.slice(i + 1)]
		load()
	}
	function removePick(song: Song) {
		picks.songs = picks.songs.filter((s) => s.id !== song.id)
		hideSuggestion(song, context)
	}
	/* "Recommended" at the bottom of an own playlist, like Spotify: songs that go with it
	 * (server: mixes.recommended), "+" adds one, Refresh shows others. Not the Smart
	 * Shuffle picks already shown between the rows. */
	let recs = $state<Song[]>([])
	let recPage = 0
	let recBusy = $state(false)
	const recShown = $derived(recs.filter((s) => !picks.songs.some((p) => p.id === s.id)))
	async function loadRecs(page = recPage) {
		recBusy = true
		try {
			recs = await getRecommended(id, page)
			recPage = page
		} catch {
			recs = []
		}
		recBusy = false
	}
	$effect(() => {
		if (own && playlist && songs.length) untrack(() => !recs.length && !recBusy && loadRecs(0))
	})
	async function addRec(song: Song) {
		recs = recs.filter((s) => s.id !== song.id)
		try {
			await api('updatePlaylist', { playlistId: id, songIdToAdd: song.id })
			toast(t('Aggiunto a {0}', playlist!.name))
			load()
			library.refreshPlaylists()
		} catch {
			toast(t('Non è stato possibile salvare'))
		}
	}
	const recContext = $derived({ kind: 'playlist' as const, title: t('Consigliati per {0}', playlist?.name ?? '') })
	const playPick = (song: Song) => player.playSuggestion(song, all.map((x) => x.song), context)
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 160) / 60)))
	const SORTS: [SongSort, string][] = [
		['custom', t('Ordine personalizzato')],
		['title', t('Titolo')],
		['artist', t('Artista')],
		['album', t('Album')],
		['added', t('Aggiunti di recente')]
	]

	async function removeAt(indexes: number[]) {
		const before = songs
		playlist!.entry = songs.filter((_, i) => !indexes.includes(i))
		try {
			await api('updatePlaylist', { playlistId: id, songIndexToRemove: indexes })
			// undo writes the old list back, so the songs return to their places
			toast(t('Rimosso da {0}', playlist!.name), { label: t('Annulla|undo'), run: () => restore(before) })
			library.refreshPlaylists()
		} catch {
			load()
			toast(t('Non è stato possibile salvare'))
		}
	}
	async function restore(list: Song[]) {
		if (playlist) playlist.entry = list
		try {
			await api('createPlaylist', { playlistId: id, songId: list.map((s) => s.id) })
			library.refreshPlaylists()
		} catch {
			load()
			toast(t('Non è stato possibile salvare'))
		}
	}
	// on the computer: the selected rows; Smart Shuffle picks are not in the playlist
	const sel = new Selection(() => rows.map((r) => (r.pick ? r.song : r.row.song)), {
		remove: (at) => {
			const indexes = at.flatMap((i) => {
				const r = rows[i]
				return r && !r.pick ? [r.row.index] : []
			})
			return own && indexes.length ? () => removeAt(indexes) : undefined
		},
		list: () => (own || mix ? undefined : { id, title: playlist?.name ?? '' })
	})

	/* Dragging rows of an own playlist reorders it on the computer, like Spotify: only in
	 * the playlist's own order and without a search; a line shows where they land. */
	let tracksEl = $state<HTMLElement>()
	let dropAt = $state(-1)
	let dropY = $state(0)
	const reorderable = $derived(layout.desktop && own && sort === 'custom' && !filter)
	function dragOver(e: DragEvent) {
		if (!reorderable || dragged()?.from !== sel || !tracksEl) return
		e.preventDefault()
		e.dataTransfer!.dropEffect = 'move'
		const rowEls = [...tracksEl.children].filter((x) => x.classList.contains('drow')) as HTMLElement[]
		const i = rowEls.findIndex((x) => e.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2)
		dropAt = i < 0 ? rowEls.length : i
		const el = rowEls[Math.min(dropAt, rowEls.length - 1)]
		dropY = el ? el.offsetTop + (i < 0 ? el.offsetHeight : 0) : 0
	}
	async function dropRows(e: DragEvent) {
		const d = dragged()
		const target = dropAt
		dropAt = -1
		if (!reorderable || d?.from !== sel) return
		e.preventDefault()
		// rows count Smart Shuffle picks too: back to playlist positions
		const at = d.at.flatMap((i) => (rows[i] && !rows[i].pick ? [rows[i].row.index] : []))
		const next = rows.slice(target).find((r) => !r.pick)
		const to = next && !next.pick ? next.row.index : songs.length
		const list = moveMany(songs, at, to)
		if (!at.length || list.every((s, i) => s === songs[i])) return
		playlist!.entry = list
		try {
			await api('createPlaylist', { playlistId: id, songId: list.map((s) => s.id) })
			library.refreshPlaylists()
		} catch {
			load()
			toast(t('Non è stato possibile salvare'))
		}
	}

	function setSort(v: string) {
		sort = v as SongSort
		localStorage.setItem('yg-music:ordine-playlist', v)
	}
</script>

<TopBar title={playlist?.name ?? ''} {progress} {tint} />
{#if error}
	<!-- a chart never opened before is still being built (the server gives up waiting after a while) -->
	<Failed onretry={load} text={id.startsWith('mx-top-') ? t('Classifica non ancora disponibile') : undefined} />
{:else}
	<Hero cover={playlist?.coverArt} title={playlist?.name} {tint} {scrollY} placeholder="playlist" band={mix && mixBand(mix)} oncontextmenu={(e) => playlist && (e.preventDefault(), handleCollectionMenu(e, { kind: 'playlist', value: playlist }, { onchange: load, onpage: true }))}>
		<div class="info">
			{#if layout.desktop && playlist}<p class="kind">{playlist.public ? t('Playlist pubblica') : t('Playlist')}</p>{/if}
			<h1>{playlist?.name ?? ''}</h1>
			{#if playlist?.comment}<p class="comment">{playlist.comment}</p>{/if}
			{#if playlist}
				<div class="byline">
					<p class="owner">{own || theirs ? (playlist.owner ?? '') : mix ? 'yG Music' : 'Deezer'}</p>
					<p class="meta">{tn(songs.length, '1 brano', '{0} brani')}{playlist.duration ? ` • ${totalDuration(playlist.duration)}` : ''}</p>
				</div>
			{/if}
		</div>
	</Hero>
	<div class="actions">
		{#if mix?.kind === 'blend'}
			<button class="icon press" onclick={async () => { await leaveBlend(id); await library.refresh(); history.back() }} aria-label={t('Esci dalla Blend')} title={t('Esci dalla Blend')}>
				<Icon name="close" size={22} weight={1.8} />
			</button>
		{:else if !own && !theirs}
			<button class="icon press" class:on={saved} onclick={async () => playlist && (mix ? library.toggleMix(playlist) : (await library.toggle({ kind: 'album', value: { id, name: playlist.name } }), library.refreshPlaylists()))} aria-label={saved ? t('Rimuovi dalla libreria') : t('Salva nella libreria')}>
				<Icon name={saved ? 'saved-circle' : 'add-circle'} size={26} weight={1.6} />
			</button>
		{/if}
		{#if !mix}<DownloadButton {id} onclick={() => playlist && downloads.toggle({ kind: 'playlist', value: playlist }, songs)} />{/if}
		<button class="icon press" onclick={(e) => playlist && handleCollectionMenu(e, { kind: 'playlist', value: playlist }, { onchange: load, onpage: true })} aria-label={t('Altre opzioni per la playlist')}>
			<Icon name="more" size={22} />
		</button>
		<span class="grow"></span>
		{#if layout.desktop}
			<label class="dfind" class:open={finding || filter}>
				<button class="icon" data-find onclick={() => (finding = !finding)} aria-label={t('Cerca in questa pagina')}><Icon name="search" size={18} /></button>
				{#if finding || filter}
					<input bind:value={filter} placeholder={t('Cerca in questa pagina')} type="search" {@attach (el) => { if (!filter) el.focus() }} onblur={() => !filter && (finding = false)} />
				{/if}
			</label>
			<button class="dsort" onclick={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: setSort })}>{SORTS.find(([v]) => v === sort)?.[1]}<Icon name="list" size={18} /></button>
		{/if}
		<button class="icon press shuffle" class:on={player.q.shuffle} onclick={() => player.toggleShuffle(smartOk)} aria-label={t('Riproduzione casuale')}><Icon name={player.q.shuffle && player.q.smart && smartOk ? 'shuffle-smart' : 'shuffle'} size={24} /></button>
		<PlayButton playing={player.isFrom(context) && player.playing} disabled={!playlist} onclick={() => player.playFrom(context, all.map((x) => x.song))} />
	</div>
	{#if own && playlist}
		<div class="chips">
			<button class="chip press-soft" onclick={() => openSheet(AddSongs, { playlist: playlist!, onadded: load })}><Icon name="plus" size={16} />{t('Aggiungi')}</button>
			<button class="chip press-soft" onclick={() => openSheet(PlaylistEdit, { playlist: playlist!, onsaved: load })}><Icon name="pencil" size={16} />{layout.desktop ? t('Nome e dettagli') : t('Modifica')}</button>
		</div>
	{/if}
	{#if layout.desktop}
		<!-- le colonne di SongRow sul computer -->
		<div class="thead"><span>#</span><span>{t('Titolo')}</span><span>{t('Album')}</span><span></span><span class="clock"><Icon name="clock" size={16} /></span><span></span></div>
	{:else}
		<FindBar bind:value={filter} sortLabel={SORTS.find(([v]) => v === sort)?.[1]} onsort={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: setSort })} />
	{/if}
	<div class="tracks" bind:this={tracksEl} ondragover={dragOver} ondragleave={(e) => !tracksEl?.contains(e.relatedTarget as Node) && (dropAt = -1)} ondrop={dropRows} role="list">
		{#if dropAt >= 0}<i class="dropline" style:top="{dropY - 1}px"></i>{/if}
		{#each rows as r, i (r.pick ? 'consiglio' + r.song.id : r.row.song.id + r.row.index)}
			{#if r.pick}
				<SongRow song={r.song} onplay={() => playPick(r.song)} select={sel.row(i)} suggest={{ onadd: () => addPick(r.song), onremove: () => removePick(r.song) }} />
			{:else}
				{@const { song, index } = r.row}
				<SongRow {song} index={i + 1} onplay={() => play(index)} select={sel.row(i)} playlist={own ? { id, index, onremove: () => removeAt([index]) } : undefined} list={own || mix ? undefined : { id, title: playlist?.name ?? '' }} />
			{/if}
		{:else}
			{#if playlist}
				<p class="empty">{filter ? t('Nessun risultato per "{0}"', filter) : t('Questa playlist è vuota')}</p>
			{:else}
				<div class="loading"><span class="spinner"></span></div>
			{/if}
		{/each}
	</div>
	{#if own && !filter && recShown.length}
		<section class="recs">
			<h2>{t('Consigliati')}</h2>
			<p class="recsub">{t('In base a quello che c’è in questa playlist')}</p>
			{#each recShown as song, i (song.id)}
				<SongRow {song} onplay={() => player.playList(recShown, i, recContext)} suggest={{ onadd: () => addRec(song) }} />
			{/each}
			<button class="refresh press-soft" disabled={recBusy} onclick={() => loadRecs(recPage + 1)}>{t('Aggiorna')}</button>
		</section>
	{/if}
{/if}

<style>
	.recs { margin-top: 40px; }
	.recs h2 { padding: 0 var(--pad); font-size: 22px; font-weight: 700; }
	.recsub { padding: 4px var(--pad) 12px; font-size: 14px; color: var(--text-2); }
	.refresh { display: block; margin: 12px 0 0 auto; margin-right: var(--pad); font-size: 14px; font-weight: 700; color: var(--text-2); padding: 8px 4px; }
	.refresh:hover { color: var(--text); }
	.dropline { position: absolute; left: 16px; right: 16px; height: 2px; background: var(--accent); z-index: 2; pointer-events: none; }
	.info { position: relative; padding: 0 var(--pad) 12px; }
	h1 { font-size: 24px; font-weight: 700; line-height: 1.15; }
	.comment { margin-top: 6px; font-size: 13px; color: var(--text-2); }
	.owner { margin-top: 8px; font-size: 13px; font-weight: 700; }
	.meta { margin-top: 4px; font-size: 13px; color: var(--text-2); }
	.actions { position: relative; display: flex; align-items: center; gap: 20px; padding: 0 var(--pad) 14px; }
	.icon { color: var(--text-2); display: grid; place-items: center; }
	.icon.on { color: var(--accent); }
	.grow { flex: 1; }
	.chips { position: relative; display: flex; gap: 8px; padding: 0 var(--pad) 12px; }
	.chip { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; padding: 7px 12px; border-radius: 999px; background: rgb(255 255 255 / 0.1); }
	.tracks { position: relative; }
	/* sul computer come Spotify: tipo sopra il titolo, autore e brani su una riga,
	   play per primo, ricerca e ordine a destra, intestazione delle colonne */
	.kind { font-size: 14px; font-weight: 600; }
	:global(html.desktop) .info { padding: 0; }
	:global(html.desktop) .byline { display: flex; align-items: baseline; gap: 6px; margin-top: 8px; }
	:global(html.desktop) .byline .owner { margin: 0; font-size: 14px; }
	:global(html.desktop) .byline .meta { margin: 0; font-size: 14px; }
	:global(html.desktop) .byline .meta::before { content: '•'; margin-right: 6px; }
	:global(html.desktop) .comment { font-size: 14px; margin-top: 8px; }
	:global(html.desktop) .actions { gap: 24px; padding: 8px 24px 24px; }
	:global(html.desktop) .actions > :global(.play) { order: -3; width: 56px !important; height: 56px !important; }
	:global(html.desktop) .shuffle { order: -2; }
	:global(html.desktop) .grow { order: 1; }
	.dfind, .dsort { order: 2; }
	.dfind { display: flex; align-items: center; gap: 6px; border-radius: 4px; }
	.dfind.open { background: rgb(255 255 255 / 0.1); padding-right: 10px; }
	.dfind .icon { width: 32px; height: 32px; }
	.dfind input { width: 180px; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 14px; user-select: text; -webkit-user-select: text; }
	.dfind input::-webkit-search-cancel-button { display: none; }
	.dsort { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-2); white-space: nowrap; }
	.dsort:hover, .dfind .icon:hover { color: var(--text); }
	:global(html.desktop) .chips { padding: 0 24px 20px; }
	:global(html.desktop) .chip { font-size: 14px; font-weight: 700; padding: 8px 16px; }
	.thead { position: relative; display: grid; grid-template-columns: 32px minmax(0, 4fr) minmax(0, 3fr) 32px 52px 32px; gap: 12px; align-items: center; height: 36px; margin: 0 8px 8px; padding: 0 16px 0 8px; border-bottom: 1px solid var(--divider); font-size: 14px; color: var(--text-2); }
	.thead > :first-child { text-align: center; }
	.thead .clock { display: flex; justify-content: flex-end; }
	@container (max-width: 620px) {
		.thead { grid-template-columns: 32px minmax(0, 1fr) 32px 52px 32px; }
		.thead > :nth-child(3) { display: none; }
	}
	.empty { padding: 32px var(--pad); text-align: center; color: var(--text-2); font-size: 14px; }
</style>
