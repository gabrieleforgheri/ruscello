<script lang="ts">
	import { api, getPlaylist, type Playlist } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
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

	/* La pagina di una playlist (PlaylistView.swift). Le proprie si
	 * modificano; quelle di Deezer ("dp-") si ascoltano e si salvano. */
	let { id, scrollY }: { id: string; scrollY: number } = $props()

	let playlist = $state<Playlist>()
	let error = $state(false)
	let tint = $state('#3a3a3a')
	let filter = $state('')
	let sort = $state<SongSort>((localStorage.getItem('yg-music:ordine-playlist') as SongSort) || 'custom')

	async function load() {
		error = false
		try {
			playlist = (await downloads.playlist(id)) ?? (await getPlaylist(id))
		} catch {
			error = true
			return
		}
		tintOf(playlist.coverArt).then((c) => c && (tint = css(c)))
	}
	load()

	const own = $derived(!id.startsWith('dp-'))
	const songs = $derived(playlist?.entry ?? [])
	// la ricerca sceglie da dove partire, non cosa suonare: in coda va tutta la playlist, come Spotify
	const all = $derived(arrange(songs, sort, ''))
	const shown = $derived(filter ? arrange(songs, sort, filter) : all)
	const play = (at: number) => player.playList(all.map((x) => x.song), all.findIndex((x) => x.index === at), context)
	const context = $derived({ kind: 'playlist' as const, title: playlist?.name ?? '', id })
	const saved = $derived(library.has(id))
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 160) / 60)))
	const SORTS: [SongSort, string][] = [
		['custom', t('Ordine personalizzato')],
		['title', t('Titolo')],
		['artist', t('Artista')],
		['album', t('Album')],
		['added', t('Aggiunti di recente')]
	]

	async function removeAt(index: number) {
		const removed = songs[index]
		playlist!.entry = songs.filter((_, i) => i !== index)
		try {
			await api('updatePlaylist', { playlistId: id, songIndexToRemove: index })
			toast(t('Rimosso da {0}', playlist!.name))
			library.refreshPlaylists()
		} catch {
			if (removed) load()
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
	<Failed onretry={load} />
{:else}
	<Hero cover={playlist?.coverArt} {tint} {scrollY} placeholder="playlist">
		<div class="info">
			<h1>{playlist?.name ?? ''}</h1>
			{#if playlist?.comment}<p class="comment">{playlist.comment}</p>{/if}
			{#if playlist}
				<p class="owner">{own ? (playlist.owner ?? '') : 'Deezer'}</p>
				<p class="meta">{tn(songs.length, '1 brano', '{0} brani')}{playlist.duration ? ` • ${totalDuration(playlist.duration)}` : ''}</p>
			{/if}
		</div>
	</Hero>
	<div class="actions">
		{#if !own}
			<button class="icon press" class:on={saved} onclick={async () => playlist && (await library.toggle({ kind: 'album', value: { id, name: playlist.name } }), library.refreshPlaylists())} aria-label={saved ? t('Rimuovi dalla libreria') : t('Salva nella libreria')}>
				<Icon name={saved ? 'saved-circle' : 'add-circle'} size={26} weight={1.6} />
			</button>
		{/if}
		<button class="icon press" class:on={downloads.has(id)} onclick={() => playlist && downloads.toggle({ kind: 'playlist', value: playlist }, songs)} aria-label={downloads.has(id) ? t('Rimuovi download') : t('Scarica')}>
			<Icon name={downloads.has(id) ? 'downloaded' : 'download'} size={26} weight={1.6} />
		</button>
		<button class="icon press" onclick={() => playlist && openSheet(CollectionActions, { target: { kind: 'playlist', value: playlist, onchange: load }, onpage: true })} aria-label={t('Altre opzioni per la playlist')}>
			<Icon name="more" size={22} />
		</button>
		<span class="grow"></span>
		<button class="icon press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle()} aria-label={t('Riproduzione casuale')}><Icon name="shuffle" size={24} /></button>
		<PlayButton playing={player.isFrom(context) && player.playing} onclick={() => player.playFrom(context, all.map((x) => x.song))} />
	</div>
	{#if own && playlist}
		<div class="chips">
			<button class="chip press-soft" onclick={() => openSheet(AddSongs, { playlist: playlist!, onadded: load })}><Icon name="plus" size={16} />{t('Aggiungi')}</button>
			<button class="chip press-soft" onclick={() => openSheet(PlaylistEdit, { playlist: playlist!, onsaved: load })}><Icon name="pencil" size={16} />{t('Modifica')}</button>
		</div>
	{/if}
	<FindBar bind:value={filter} sortLabel={SORTS.find(([v]) => v === sort)?.[1]} onsort={() => openSheet(SortSheet, { options: SORTS, selected: sort, onselect: setSort })} />
	<div class="tracks">
		{#each shown as { song, index }, i (song.id + index)}
			<SongRow {song} index={i + 1} onplay={() => play(index)} playlist={own ? { id, index, onremove: () => removeAt(index) } : undefined} />
		{:else}
			{#if playlist}
				<p class="empty">{filter ? t('Nessun risultato per "{0}"', filter) : t('Questa playlist è vuota')}</p>
			{:else}
				<div class="loading"><span class="spinner"></span></div>
			{/if}
		{/each}
	</div>
{/if}

<style>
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
	.empty { padding: 32px var(--pad); text-align: center; color: var(--text-2); font-size: 14px; }
</style>
