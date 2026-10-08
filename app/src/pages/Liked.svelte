<script lang="ts">
	import { getContext } from 'svelte'
	import { library } from '../lib/library.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { arrange, topGenres, type SongSort } from '../lib/sorting.ts'
	import { me } from '../lib/me.svelte.ts'
	import type { Song } from '../lib/subsonic.ts'
	import { pagePicks } from '../lib/picks.svelte.ts'
	import { addSuggestion, hideSuggestion, interleave } from '../lib/smart.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import SongRow from '../components/SongRow.svelte'
	import PlayButton from '../components/PlayButton.svelte'
	import Icon from '../components/Icon.svelte'
	import DownloadButton from '../components/DownloadButton.svelte'
	import FindBar from '../components/FindBar.svelte'
	import SortSheet from '../components/SortSheet.svelte'
	import Chip from '../components/Chip.svelte'

	/* Brani che ti piacciono (LikedSongsView.swift): i brani con la stella,
	 * dal piu' recente. */
	let { scrollY }: { scrollY: number } = $props()
	getContext<((c: string) => void) | undefined>('tinta-pagina')?.('#5038a0')
	let filter = $state('')
	let sort = $state<SongSort>('custom')
	// genre chips like Spotify: a chosen genre is what plays; the search only picks where to start
	const genres = $derived(topGenres(library.songs, me.likedGenresMin, me.likedGenresMax))
	let genre = $state<string>()
	const ofGenre = (list: { song: Song; index: number }[]) => (genre && genres.includes(genre) ? list.filter((x) => x.song.genre === genre) : list)
	// la ricerca sceglie da dove partire, non cosa suonare: in coda va tutta la lista, come Spotify
	const all = $derived(ofGenre(arrange(library.songs, sort, '')))
	const shown = $derived(filter ? ofGenre(arrange(library.songs, sort, filter)) : all)
	const play = (at: number) => player.playList(all.map((x) => x.song), all.findIndex((x) => x.index === at), context)
	const context = { kind: 'liked' as const, title: t('Brani che ti piacciono'), id: 'liked' }
	const smartOk = $derived(library.songs.length >= 15)
	/** I consigli dello Smart Shuffle in mezzo alle righe, come Spotify (smart.ts). */
	const pickId = $derived(smartOk ? context.id : undefined)
	const picks = pagePicks(() => pickId)
	const rows = $derived(filter || genre ? shown.map((row) => ({ pick: false as const, row })) : interleave(shown, picks.songs))
	async function addPick(song: Song) {
		const more = await addSuggestion(song, context)
		if (!more) return
		const i = picks.songs.findIndex((s) => s.id === song.id)
		picks.songs = [...picks.songs.slice(0, i), ...more, ...picks.songs.slice(i + 1)]
	}
	function removePick(song: Song) {
		picks.songs = picks.songs.filter((s) => s.id !== song.id)
		hideSuggestion(song, context)
	}
	const sel = new Selection(() => rows.map((r) => (r.pick ? r.song : r.row.song)))
	const playPick = (song: Song) => player.playSuggestion(song, all.map((x) => x.song), context)
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 100) / 60)))
	const SORTS: [SongSort, string][] = [['custom', t('Aggiunti di recente')], ['title', t('Titolo')], ['artist', t('Artista')], ['album', t('Album')]]
</script>

<TopBar title={t('Brani che ti piacciono')} {progress} tint="#5038a0" />
<div class="bg"></div>
<div class="head">
	<FindBar bind:value={filter} sortLabel={SORTS.find(([v]) => v === sort)?.[1]} onsort={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: (v: string) => (sort = v as SongSort) })} />
	<h1>{t('Brani che ti piacciono')}</h1>
	<p class="meta">{tn(library.songs.length, '1 brano', '{0} brani')}</p>
	<div class="actions">
		<DownloadButton id="liked" onclick={() => downloads.toggle({ kind: 'liked' }, library.songs)} />
		<span class="grow"></span>
		<button class="icon press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle(smartOk)} aria-label={t('Riproduzione casuale')}><Icon name={player.q.shuffle && player.q.smart && smartOk ? 'shuffle-smart' : 'shuffle'} size={24} /></button>
		<PlayButton playing={player.isFrom(context) && player.playing} disabled={!library.loaded} onclick={() => player.playFrom(context, all.map((x) => x.song))} />
	</div>
	{#if genres.length}
		<div class="chips">
			{#each genres as g (g)}<Chip selected={genre === g} onclick={() => (genre = genre === g ? undefined : g)}>{g}</Chip>{/each}
		</div>
	{/if}
</div>
{#each rows as r, i (r.pick ? 'consiglio' + r.song.id : r.row.song.id)}
	{#if r.pick}
		<SongRow song={r.song} onplay={() => playPick(r.song)} select={sel.row(i)} suggest={{ onadd: () => addPick(r.song), onremove: () => removePick(r.song) }} />
	{:else}
		<SongRow song={r.row.song} index={i + 1} onplay={() => play(r.row.index)} select={sel.row(i)} />
	{/if}
{:else}
	{#if library.loaded}
		<div class="empty">
			<p class="title">{filter ? t('Nessun risultato per "{0}"', filter) : t('I brani che ti piacciono compaiono qui')}</p>
			{#if !filter}<p>{t('Tocca il + accanto a un brano per ritrovarlo qui.')}</p>{/if}
		</div>
	{/if}
{/each}

<style>
	/* sotto le righe: sul computer le righe non sono posizionate e la coprirebbe */
	.bg { position: absolute; z-index: -1; top: 0; left: 0; right: 0; height: 340px; background: linear-gradient(#5038a0, var(--base)); pointer-events: none; }
	.bg::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 100vh; background: #5038a0; }
	.head { position: relative; padding-top: calc(var(--safe-top) + 60px); }
	h1 { font-size: 24px; font-weight: 700; padding: 0 var(--pad); }
	.meta { font-size: 13px; color: var(--text-2); padding: 6px var(--pad) 0; }
	.actions { display: flex; align-items: center; gap: 20px; padding: 12px var(--pad) 12px; }
	.icon { color: var(--text-2); display: grid; place-items: center; }
	.icon.on { color: var(--accent); }
	.grow { flex: 1; }
	.chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding: 0 var(--pad) 12px; }
	.empty { padding: 48px 32px; text-align: center; font-size: 14px; color: var(--text-2); }
	.empty .title { font-size: 18px; font-weight: 700; color: var(--text); margin-bottom: 6px; }
</style>
