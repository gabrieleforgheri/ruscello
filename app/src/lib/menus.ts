import { jam, showJam, startJam } from './jam.svelte.ts'
import JamInvite from '../components/JamInvite.svelte'
import { api, getPlaylist, type Album, type Artist, type Playlist, type Song } from './subsonic.ts'
import { songsOf, type Collection } from './collection.ts'
import { player } from './player.svelte.ts'
import { library, isOwn } from './library.svelte.ts'
import { downloads } from './offline.svelte.ts'
import { openContextMenu, type MenuItem } from './contextmenu.svelte.ts'
import { addToPlaylist, newPlaylist } from './save.ts'
import { back, go } from './router.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import { share, songRoute, playlistRoute } from './share.ts'
import { radioRoute, isMix } from './mixes.ts'
import {
	hiddenState,
	isHiddenIn,
	isSnoozed,
	isTasteExcluded,
	toggleHiddenIn,
	toggleSnooze,
	toggleTaste,
	isPlaylistTasteExcluded,
	togglePlaylistTaste
} from './hidden.svelte.ts'
import { openSheet, closeSheet } from './sheet.svelte.ts'
import { layout } from './layout.svelte.ts'
import CreditsCard from '../components/CreditsCard.svelte'
import SongActions from '../components/SongActions.svelte'
import CollectionActions from '../components/CollectionActions.svelte'
import NamePrompt from '../components/NamePrompt.svelte'
import ConfirmSheet from '../components/ConfirmSheet.svelte'
import PlaylistEdit from '../components/PlaylistEdit.svelte'

export type SongMenuOptions = {
	playlist?: { id: string; onremove?: () => void }
	list?: { id: string; title: string }
	onremoveQueue?: () => void
	remove?: () => void
}

export type TargetCollection =
	| { kind: 'album'; value: Album }
	| { kind: 'playlist'; value: Playlist }
	| { kind: 'artist'; value: Artist }
	| { kind: 'liked' }

export type CollectionMenuOptions = {
	onchange?: () => void
	onpage?: boolean
	pin?: { pinned: boolean; toggle: () => void }
}

/** "Hide song" (in an album or a playlist not one's own), "Snooze", taste profile: like Spotify. */
export function hideItems(song: Song, list?: { id: string; title: string }): (MenuItem | null)[] {
	return [
		null,
		...(list ? [{ icon: 'minus-circle', label: isHiddenIn(list.id, song.id) ? t('Mostra il brano') : t('Nascondi il brano'), run: () => toggleHiddenIn(list, song) } satisfies MenuItem] : []),
		{ icon: 'clock', label: isSnoozed(song.id) ? t('Annulla il posticipo') : t('Posticipa per {0} giorni', hiddenState.snoozeDays), run: () => toggleSnooze(song) },
		{ icon: 'minus-circle', label: isTasteExcluded(song.id) ? t('Includi nel profilo dei gusti') : t('Escludi dal profilo dei gusti'), run: () => toggleTaste(song) }
	]
}

export function songMenuItems(songs: Song[], opts?: SongMenuOptions): (MenuItem | null)[] {
	const ids = songs.map((s) => s.id)
	const one = songs.length === 1 ? songs[0] : undefined
	const liked = songs.every((s) => library.has(s))
	const remove = opts?.remove ?? opts?.playlist?.onremove
	const mine = library.playlists.filter(isOwn)
	return [
		{ icon: 'list', label: t('Aggiungi alla coda'), run: () => (player.enqueue(songs, 'last'), toast(t('Aggiunto alla coda'))) },
		{ icon: 'queue', label: t('Riproduci dopo'), run: () => (player.enqueue(songs, 'next'), toast(t('Riproduci dopo'))) },
		{ icon: liked ? 'heart-fill' : 'heart', accent: liked, label: liked ? t('Rimuovi dai brani che ti piacciono') : t('Aggiungi ai brani che ti piacciono'), run: () => library.setLiked(songs, !liked) },
		...(opts?.onremoveQueue ? [{ icon: 'close', label: t('Rimuovi dalla coda'), run: opts.onremoveQueue } satisfies MenuItem] : []),
		...(remove ? [{ icon: 'minus-circle', label: t('Rimuovi da questa playlist'), run: remove } satisfies MenuItem] : []),
		{
			icon: 'plus',
			label: t('Aggiungi a una playlist'),
			sub: [
				{ icon: 'plus', label: t('Nuova playlist'), run: () => newPlaylist(ids) },
				...(mine.length ? [null] : []),
				...mine.map((p): MenuItem => ({ icon: 'playlist', label: p.name, run: () => addToPlaylist(p.id, p.name, ids) }))
			]
		},
		...(one ? [null, { icon: 'radio', label: t('Vai alla radio del brano'), run: () => go(radioRoute(one.id)) } satisfies MenuItem] : []),
		// like Spotify on the computer: "Start a Jam" from a song's menu, with that song playing
		...(one && !jam.id ? [{ icon: 'jam', label: t('Avvia una Jam'), run: async () => { if (await startJam()) (player.playList([one], 0), showJam(), openSheet(JamInvite, {})) } } satisfies MenuItem] : []),
		...(one?.artistId || one?.albumId ? [null] : []),
		...(one?.artistId ? [{ icon: 'artist', label: t("Vai all'artista"), run: () => go({ name: 'artist', id: one.artistId! }) } satisfies MenuItem] : []),
		...(one?.albumId ? [{ icon: 'album', label: t("Vai all'album"), run: () => go({ name: 'album', id: one.albumId! }) } satisfies MenuItem] : []),
		...(one ? hideItems(one, opts?.list) : []),
		...(one ? [{ icon: 'note', label: t('Mostra i crediti'), run: () => openSheet(CreditsCard, { song: one, full: true }) } satisfies MenuItem] : []),
		...(one && songRoute(one) ? [null, { icon: 'share', label: t('Copia il link del brano'), run: () => share(songRoute(one)!, one.title) } satisfies MenuItem] : [])
	]
}

export function openSongMenu(e: MouseEvent, song: Song | Song[], opts?: SongMenuOptions) {
	e.preventDefault()
	const songs = Array.isArray(song) ? song : [song]
	if (!songs.length) return
	openContextMenu(e, songMenuItems(songs, opts))
}

export function handleSongMenu(e: MouseEvent | undefined, song: Song, opts?: SongMenuOptions) {
	if (e && layout.desktop) {
		openSongMenu(e, song, opts)
	} else {
		openSheet(SongActions, { song, playlist: opts?.playlist ? { id: opts.playlist.id, index: 0, onremove: opts.playlist.onremove ?? (() => {}) } : undefined, list: opts?.list })
	}
}

export function copyMix(m: Playlist) {
	openSheet(NamePrompt, {
		title: t('Dai un nome alla playlist'),
		initial: m.name,
		confirm: t('Crea'),
		onsave: async (name: string) => {
			await api('createPlaylist', { name, songId: (await songsOf({ kind: 'playlist', value: m })).map((s) => s.id) })
			await library.refreshPlaylists()
			toast(t('Playlist creata'))
			closeSheet()
		}
	})
}

export function renamePlaylist(p: Playlist, onchange?: () => void) {
	openSheet(NamePrompt, {
		title: t('Modifica nome'),
		initial: p.name,
		confirm: t('Salva'),
		onsave: async (name: string) => {
			await api('updatePlaylist', { playlistId: p.id, name })
			await library.refreshPlaylists()
			onchange?.()
			closeSheet()
		}
	})
}

export function removePlaylist(p: Playlist, onpage?: boolean) {
	openSheet(ConfirmSheet, {
		title: t('Vuoi eliminare {0}?', p.name),
		confirm: t('Elimina'),
		onconfirm: async () => {
			await api('deletePlaylist', { id: p.id })
			await library.refreshPlaylists()
			toast(t('Playlist eliminata'))
			closeSheet()
			if (onpage) setTimeout(back, 350)
		}
	})
}

function collectionDownload(target: Collection): MenuItem {
	const a = downloads.action(target.value.id)
	return {
		icon: a.icon,
		accent: a.accent,
		label: a.label,
		run: async () => downloads.toggle(target as never, await songsOf(target))
	}
}

export function collectionMenuItems(target: TargetCollection, opts?: CollectionMenuOptions): (MenuItem | null)[] {
	const mine = library.playlists.filter(isOwn)
	if (target.kind === 'liked') {
		return [
			{ icon: 'list', label: t('Aggiungi alla coda'), run: () => (player.enqueue(library.songs, 'last'), toast(t('Aggiunto alla coda'))) },
			{ icon: 'queue', label: t('Riproduci dopo'), run: () => (player.enqueue(library.songs, 'next'), toast(t('Riproduci dopo'))) },
			...(opts?.pin ? [{ icon: 'pin', label: opts.pin.pinned ? t('Togli dai fissati') : t('Fissa playlist'), run: opts.pin.toggle, accent: opts.pin.pinned } satisfies MenuItem] : []),
			{ icon: 'share', label: t('Copia il link'), run: () => share({ name: 'liked' }, t('Brani che ti piacciono')) }
		]
	}
	if (target.kind === 'artist') {
		const a = target.value
		const followed = library.has(a.id)
		return [
			{ icon: followed ? 'close' : 'plus', accent: followed, label: followed ? t('Smetti di seguire') : t('Segui'), run: () => library.toggle({ kind: 'artist', value: a }) },
			...(opts?.pin ? [{ icon: 'pin', label: opts.pin.pinned ? t('Togli dai fissati') : t('Fissa artista'), run: opts.pin.toggle, accent: opts.pin.pinned } satisfies MenuItem] : []),
			{ icon: 'radio', label: t("Vai alla radio dell'artista"), run: () => go(radioRoute(a.id)) },
			null,
			{ icon: 'queue', label: t('Riproduci dopo'), run: async () => { player.enqueue(await songsOf(target), 'next'); toast(t('Riproduci dopo')) } },
			{ icon: 'list', label: t('Aggiungi alla coda'), run: async () => { player.enqueue(await songsOf(target), 'last'); toast(t('Aggiunto alla coda')) } },
			null,
			{ icon: 'share', label: t('Copia il link'), run: () => share({ name: 'artist', id: a.id }, a.name) },
			...(opts?.onpage ? [] : [{ icon: 'artist', label: t("Vai all'artista"), run: () => go({ name: 'artist', id: a.id }) } satisfies MenuItem])
		]
	}
	if (target.kind === 'album') {
		const a = target.value
		const saved = library.has(a.id)
		return [
			{ icon: 'list', label: t('Aggiungi alla coda'), run: async () => { player.enqueue(await songsOf(target), 'last'); toast(t('Aggiunto alla coda')) } },
			{ icon: 'queue', label: t('Riproduci dopo'), run: async () => { player.enqueue(await songsOf(target), 'next'); toast(t('Riproduci dopo')) } },
			{ icon: saved ? 'heart-fill' : 'heart', accent: saved, label: saved ? t('Rimuovi dalla libreria') : t('Aggiungi alla libreria'), run: () => library.toggle({ kind: 'album', value: a }) },
			{
				icon: 'plus',
				label: t('Aggiungi a una playlist'),
				sub: [
					{ icon: 'plus', label: t('Nuova playlist'), run: async () => newPlaylist((await songsOf(target)).map((s) => s.id)) },
					...(mine.length ? [null] : []),
					...mine.map((p): MenuItem => ({ icon: 'playlist', label: p.name, run: async () => addToPlaylist(p.id, p.name, (await songsOf(target)).map((s) => s.id)) }))
				]
			},
			null,
			collectionDownload({ kind: 'album', value: a }),
			...(a.artistId ? [{ icon: 'artist', label: t("Vai all'artista"), run: () => go({ name: 'artist', id: a.artistId! }) } satisfies MenuItem] : []),
			...(opts?.pin ? [{ icon: 'pin', label: opts.pin.pinned ? t('Togli dai fissati') : t('Fissa album'), run: opts.pin.toggle, accent: opts.pin.pinned } satisfies MenuItem] : []),
			null,
			{ icon: 'share', label: t('Copia il link'), run: () => share({ name: 'album', id: a.id }, a.name) },
			...(opts?.onpage ? [] : [{ icon: 'album', label: t("Vai all'album"), run: () => go({ name: 'album', id: a.id }) } satisfies MenuItem])
		]
	}
	const p = target.value
	const mix = isMix(p.id)
	const own = isOwn(p)
	const theirs = !own && !mix && !p.id.startsWith('dp-')
	const saved = library.has(p.id)
	return [
		{ icon: 'list', label: t('Aggiungi alla coda'), run: async () => { player.enqueue(await songsOf(target), 'last'); toast(t('Aggiunto alla coda')) } },
		{ icon: 'queue', label: t('Riproduci dopo'), run: async () => { player.enqueue(await songsOf(target), 'next'); toast(t('Riproduci dopo')) } },
		...(own
			? [
					null,
					{ icon: 'pencil', label: t('Modifica dettagli'), run: async () => openSheet(PlaylistEdit, { playlist: await getPlaylist(p.id), onsaved: () => { library.refreshPlaylists(); opts?.onchange?.() } }) } satisfies MenuItem,
					{ icon: 'trash', label: t('Elimina playlist'), danger: true, run: () => removePlaylist(p, opts?.onpage) } satisfies MenuItem,
					{ icon: 'minus-circle', label: isPlaylistTasteExcluded(p.id) ? t('Includi nel profilo dei gusti') : t('Escludi dal profilo dei gusti'), run: () => togglePlaylistTaste({ id: p.id, name: p.name }) } satisfies MenuItem
				]
			: mix
				? [
						null,
						{ icon: saved ? 'heart-fill' : 'heart', accent: saved, label: saved ? t('Rimuovi dalla libreria') : t('Salva nella libreria'), run: () => library.toggleMix(p) } satisfies MenuItem,
						{ icon: 'plus', label: t('Copia come playlist'), run: () => copyMix(p) } satisfies MenuItem
					]
				: !theirs
					? [
							null,
							{ icon: saved ? 'heart-fill' : 'heart', accent: saved, label: saved ? t('Rimuovi dalla libreria') : t('Salva nella libreria'), run: async () => { await library.toggle({ kind: 'album', value: p as unknown as Album }); library.refreshPlaylists(); opts?.onchange?.() } } satisfies MenuItem
						]
					: []),
		null,
		...(mix ? [] : [collectionDownload({ kind: 'playlist', value: p })]),
		...(opts?.pin ? [{ icon: 'pin', label: opts.pin.pinned ? t('Togli dai fissati') : t('Fissa playlist'), run: opts.pin.toggle, accent: opts.pin.pinned } satisfies MenuItem] : []),
		null,
		...(mix ? [] : [{ icon: 'share', label: t('Copia il link'), run: () => share(playlistRoute(p), p.name) } satisfies MenuItem]),
		...(opts?.onpage ? [] : [{ icon: 'playlist', label: t('Vai alla playlist'), run: () => go({ name: 'playlist', id: p.id }) } satisfies MenuItem])
	]
}

export function openCollectionMenu(e: MouseEvent, target: TargetCollection, opts?: CollectionMenuOptions) {
	e.preventDefault()
	openContextMenu(e, collectionMenuItems(target, opts))
}

export function handleCollectionMenu(e: MouseEvent | undefined, target: TargetCollection, opts?: CollectionMenuOptions) {
	if (e && layout.desktop) {
		openCollectionMenu(e, target, opts)
	} else if (target.kind !== 'liked') {
		openSheet(CollectionActions, { target, onpage: opts?.onpage })
	}
}
