<script lang="ts">
	import type { Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import ActionRow from './ActionRow.svelte'
	import SheetHeader from './SheetHeader.svelte'
	import AddToPlaylist from './AddToPlaylist.svelte'
	import CreditsCard from './CreditsCard.svelte'
	import { hiddenState, isHiddenIn, isSnoozed, isTasteExcluded, toggleHiddenIn, toggleSnooze, toggleTaste } from '../lib/hidden.svelte.ts'
	import { share, sheetShare, songRoute } from '../lib/share.ts'
	import { radioRoute } from '../lib/mixes.ts'

	/* Il menu di un brano (SongActionSheet.swift). */
	let { song, playlist, list }: { song: Song; playlist?: { id: string; index: number; onremove: () => void }; list?: { id: string; title: string } } = $props()
	const liked = $derived(library.has(song))

	function queue(where: 'next' | 'last') {
		player.enqueue([song], where)
		toast(where === 'next' ? t('Riproduci dopo') : t('Aggiunto alla coda'))
		closeSheet()
	}
</script>

<SheetHeader cover={song.coverArt} title={song.title} subtitle={song.artist} />
<div class="list">
	<ActionRow icon={liked ? 'heart-fill' : 'heart'} accent={liked} label={liked ? t('Rimuovi dai brani che ti piacciono') : t('Aggiungi ai brani che ti piacciono')} onclick={() => (library.toggle({ kind: 'song', value: song }), closeSheet())} />
	<ActionRow icon="add-circle" label={t('Aggiungi a una playlist')} onclick={() => openSheet(AddToPlaylist, { songs: [song] })} />
	{#if playlist}
		<ActionRow icon="minus" label={t('Rimuovi da questa playlist')} onclick={() => (playlist.onremove(), closeSheet())} />
	{/if}
	<ActionRow icon="queue" label={t('Riproduci dopo')} onclick={() => queue('next')} />
	<ActionRow icon="list" label={t('Aggiungi alla coda')} onclick={() => queue('last')} />
	<ActionRow icon="radio" label={t('Vai alla radio del brano')} onclick={() => go(radioRoute(song.id))} />
	{#if song.artistId}<ActionRow icon="artist" label={t("Vai all'artista")} onclick={() => go({ name: 'artist', id: song.artistId! })} />{/if}
	{#if song.albumId}<ActionRow icon="album" label={t("Vai all'album")} onclick={() => go({ name: 'album', id: song.albumId! })} />{/if}
	{#if list}
		{@const off = isHiddenIn(list.id, song.id)}
		<ActionRow icon={off ? 'plus' : 'minus-circle'} label={off ? t('Mostra il brano') : t('Nascondi il brano')} onclick={() => (toggleHiddenIn(list, song), closeSheet())} />
	{/if}
	<ActionRow icon="clock" label={isSnoozed(song.id) ? t('Annulla il posticipo') : t('Posticipa per {0} giorni', hiddenState.snoozeDays)} onclick={() => (toggleSnooze(song), closeSheet())} />
	<ActionRow icon="minus-circle" label={isTasteExcluded(song.id) ? t('Includi nel profilo dei gusti') : t('Escludi dal profilo dei gusti')} onclick={() => (toggleTaste(song), closeSheet())} />
	<ActionRow icon="note" label={t('Mostra i crediti')} onclick={() => openSheet(CreditsCard, { song, full: true })} />
	{#if songRoute(song)}<ActionRow icon="share" label={sheetShare() ? t('Condividi') : t('Copia il link')} onclick={() => (share(songRoute(song)!, song.title), closeSheet())} />{/if}
</div>

<style>
	.list { overflow-y: auto; padding: 6px 0 12px; }
</style>
