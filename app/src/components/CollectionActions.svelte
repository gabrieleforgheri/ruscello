<script lang="ts">
	import { api, getAlbum, getPlaylist, topSongs, type Album, type Artist, type Playlist, type Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { back, go } from '../lib/router.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import ActionRow from './ActionRow.svelte'
	import SheetHeader from './SheetHeader.svelte'
	import AddToPlaylist from './AddToPlaylist.svelte'
	import NamePrompt from './NamePrompt.svelte'
	import ConfirmSheet from './ConfirmSheet.svelte'

	/* Il menu di un album, di una playlist o di un artista
	 * (CollectionActionSheet.swift). Dalla pagina stessa o con una pressione
	 * lunga su una card. */
	type Target = { kind: 'album'; value: Album } | { kind: 'playlist'; value: Playlist; onchange?: () => void } | { kind: 'artist'; value: Artist }
	let { target, onpage = false }: { target: Target; onpage?: boolean } = $props()

	const v = $derived(target.value)
	const saved = $derived(library.has(v.id))
	// una playlist propria si modifica; una di Deezer ("dp-") si puo' solo salvare
	const own = $derived(target.kind === 'playlist' && !v.id.startsWith('dp-'))

	async function songs(): Promise<Song[]> {
		if (target.kind === 'album') return target.value.song ?? (await getAlbum(v.id)).song ?? []
		if (target.kind === 'playlist') return target.value.entry ?? (await getPlaylist(v.id)).entry ?? []
		return topSongs(target.value.name)
	}

	async function queue(where: 'next' | 'last') {
		closeSheet()
		player.enqueue(await songs(), where)
		toast(where === 'next' ? t('Riproduci dopo') : t('Aggiunto alla coda'))
	}

	async function toggleSave() {
		closeSheet()
		if (target.kind === 'artist') return library.toggle({ kind: 'artist', value: target.value })
		// album e playlist di Deezer si salvano con la stella; Ruscello mette le playlist salvate fra le playlist
		await library.toggle({ kind: 'album', value: v as Album })
		if (target.kind === 'playlist') library.refreshPlaylists()
	}

	function rename() {
		openSheet(NamePrompt, {
			title: t('Modifica nome'),
			initial: v.name,
			confirm: t('Salva'),
			onsave: async (name: string) => {
				await api('updatePlaylist', { playlistId: v.id, name })
				await library.refreshPlaylists()
				if (target.kind === 'playlist') target.onchange?.()
				closeSheet()
				setTimeout(closeSheet, 300)
			}
		})
	}

	function remove() {
		openSheet(ConfirmSheet, {
			title: t('Vuoi eliminare {0}?', v.name),
			confirm: t('Elimina'),
			onconfirm: async () => {
				await api('deletePlaylist', { id: v.id })
				await library.refreshPlaylists()
				toast(t('Playlist eliminata'))
				closeSheet()
				setTimeout(() => (closeSheet(), onpage && setTimeout(back, 350)), 300)
			}
		})
	}

	const subtitle = $derived(
		target.kind === 'album'
			? target.value.artist
			: target.kind === 'playlist'
				? tn(target.value.songCount ?? 0, '1 brano', '{0} brani')
				: t('Artista')
	)
</script>

<SheetHeader cover={target.kind === 'artist' ? undefined : (v as Album).coverArt} src={target.kind === 'artist' ? target.value.artistImageUrl : undefined} round={target.kind === 'artist'} title={v.name} {subtitle} />
<div class="list">
	{#if target.kind === 'artist'}
		<ActionRow icon={saved ? 'check' : 'plus'} accent={saved} label={saved ? t('Smetti di seguire') : t('Segui')} onclick={toggleSave} />
	{:else if !own}
		<ActionRow icon={saved ? 'saved-circle' : 'add-circle'} accent={saved} label={saved ? t('Rimuovi dalla libreria') : t('Aggiungi alla libreria')} onclick={toggleSave} />
	{/if}
	{#if target.kind !== 'artist'}
		<ActionRow icon={downloads.has(v.id) ? 'downloaded' : 'download'} accent={downloads.has(v.id)} label={downloads.has(v.id) ? t('Rimuovi download') : t('Scarica')} onclick={async () => (closeSheet(), downloads.toggle(target as never, await songs()))} />
		<ActionRow icon="add-circle" label={t('Aggiungi a una playlist')} onclick={async () => openSheet(AddToPlaylist, { songs: await songs() })} />
	{/if}
	<ActionRow icon="queue" label={t('Riproduci dopo')} onclick={() => queue('next')} />
	<ActionRow icon="list" label={t('Aggiungi alla coda')} onclick={() => queue('last')} />
	{#if own}
		<ActionRow icon="pencil" label={t('Modifica nome')} onclick={rename} />
		<ActionRow icon="trash" label={t('Elimina playlist')} danger onclick={remove} />
	{/if}
	{#if target.kind === 'album' && target.value.artistId}
		<ActionRow icon="artist" label={t("Vai all'artista")} onclick={() => go({ name: 'artist', id: (target.value as Album).artistId! })} />
	{/if}
	{#if !onpage}
		<ActionRow icon="right" label={target.kind === 'album' ? t("Vai all'album") : target.kind === 'playlist' ? t('Vai alla playlist') : t("Vai all'artista")} onclick={() => go({ name: target.kind, id: v.id })} />
	{/if}
</div>

<style>
	.list { overflow-y: auto; padding: 6px 0 12px; }
</style>
