import { api, getPlaylist, getPlaylists, getStarred, type Album, type Artist, type Playlist, type Song } from './subsonic.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import { downloads } from './offline.svelte.ts'
import { getMixes, isMix, mixTitle, NO_MIXES, saveMix, type Mixes } from './mixes.ts'
import { me } from './me.svelte.ts'

/* La libreria dell'utente come la vede ogni pagina: brani, album e artisti
 * salvati (star su Ruscello) e le playlist. Un cuore toccato in una pagina
 * si accende in tutte le altre. Come LibraryStore.swift di Navify. */

const SAVED = 'yg-music:libreria'
const saved = (() => {
	try {
		return JSON.parse(localStorage.getItem(SAVED) ?? 'null')
	} catch {}
})()

class Library {
	// l'ultima libreria vista: senza rete la pagina Libreria non e' vuota
	songs = $state<Song[]>(saved?.songs ?? [])
	albums = $state<Album[]>(saved?.albums ?? [])
	artists = $state<Artist[]>(saved?.artists ?? [])
	playlists = $state<Playlist[]>(saved?.playlists ?? [])
	/** I mix della Home salvati in libreria (si rinnovano ogni giorno). */
	mixes = $state<Playlist[]>(saved?.mixes ?? [])
	/** Every mix the server makes for the user (Home shelves, charts): Search looks among them. */
	made = $state<Mixes>(NO_MIXES)
	loaded = $state(!!saved)
	private liked = $derived(new Set([...this.songs, ...this.albums, ...this.artists, ...this.mixes].map((x) => x.id)))
	// su Deezer lo stesso brano ha piu' id (singolo, album, raccolte): quello
	// salvato dal singolo deve risultare salvato anche suonato dall'album
	private byName = $derived(this.songs.reduce((m, s) => m.set(songKey(s), [...(m.get(songKey(s)) ?? []), s]), new Map<string, Song[]>()))

	async refresh() {
		const [starred, playlists, mixes] = await Promise.all([getStarred(), getPlaylists(), getMixes().catch(() => undefined)])
		this.songs = starred.song
		this.albums = starred.album
		this.artists = starred.artist
		this.playlists = playlists
		if (mixes) this.made = mixes
		if (mixes) this.mixes = [...(mixes.blends ?? []), ...mixes.saved, ...mixes.savedMore].map((m) => ({ id: m.id, name: mixTitle(m), coverArt: m.coverArt }))
		this.loaded = true
		this.remember()
		// "Brani che ti piacciono" scaricato segue i cuori
		if (downloads.collections.some((c) => c.id === 'liked')) downloads.sync('liked', this.songs)
		// a downloaded playlist follows its changes too, like Spotify (made on another device)
		for (const c of downloads.collections.filter((x) => x.kind === 'playlist' && !x.id.startsWith('mx-')))
			getPlaylist(c.id)
				.then((p) => {
					const ids = (p.entry ?? []).map((s) => s.id)
					if (ids.join() !== c.songIds.join()) downloads.sync(c.id, p.entry ?? [])
				})
				.catch(() => {})
	}

	private remember() {
		try {
			localStorage.setItem(SAVED, JSON.stringify({ songs: this.songs, albums: this.albums, artists: this.artists, playlists: this.playlists, mixes: this.mixes }))
		} catch {}
	}

	async refreshPlaylists() {
		this.playlists = await getPlaylists()
		this.remember()
	}

	/** Un mix in libreria o fuori; l'interfaccia cambia subito. */
	async toggleMix(mix: Playlist) {
		const on = !this.has(mix.id)
		const before = this.mixes
		this.mixes = on ? [{ id: mix.id, name: mix.name, coverArt: mix.coverArt }, ...before] : before.filter((m) => m.id !== mix.id)
		try {
			await saveMix(mix.id, on)
			this.remember()
			toast(on ? t('Aggiunto alla tua libreria') : t('Rimosso dalla tua libreria'))
		} catch {
			this.mixes = before
			toast(t('Non è stato possibile salvare'))
		}
	}

	/** Salvato? Per un brano vale anche lo stesso brano con un altro id. */
	has(x: string | Song) {
		if (typeof x === 'string') return this.liked.has(x)
		return this.liked.has(x.id) || !!this.byName.get(songKey(x))?.some((s) => sameSong(s, x))
	}

	/** Salva o toglie; l'interfaccia cambia subito e torna indietro se il server dice no. */
	async toggle(item: { kind: 'song'; value: Song } | { kind: 'album'; value: Album } | { kind: 'artist'; value: Artist }) {
		const on = !this.has(item.kind === 'song' ? item.value : item.value.id)
		const list = item.kind === 'song' ? 'songs' : item.kind === 'album' ? 'albums' : 'artists'
		const before = this[list]
		// togliendo un brano si tolgono anche le sue copie con un altro id
		const gone = on ? [] : before.filter((x) => (item.kind === 'song' ? sameSong(x as Song, item.value) : x.id === item.value.id))
		;(this[list] as (typeof item.value)[]) = on ? [item.value, ...before] : before.filter((x) => !gone.includes(x))
		const param = item.kind === 'song' ? 'id' : item.kind === 'album' ? 'albumId' : 'artistId'
		try {
			if (on) await api('star', { [param]: item.value.id })
			else await Promise.all(gone.map((x) => api('unstar', { [param]: x.id })))
			this.remember()
			if (item.kind === 'song' && downloads.collections.some((c) => c.id === 'liked')) downloads.sync('liked', this.songs)
			if (item.kind === 'song')
				on ? toast(t('Aggiunto ai brani che ti piacciono')) : toast(t('Rimosso dai brani che ti piacciono'), { label: t('Annulla|undo'), run: () => this.setLiked(gone as Song[], true) })
			else if (item.kind === 'album') toast(on ? t('Aggiunto alla tua libreria') : t('Rimosso dalla tua libreria'))
			else toast(on ? t('Ora segui {0}', item.value.name) : t('Non segui più {0}', item.value.name))
		} catch {
			;(this[list] as (typeof item.value)[]) = before
			toast(t('Non è stato possibile salvare'))
		}
	}

	/** Saves or removes several songs at once (a selection on the computer), in one call. */
	async setLiked(songs: Song[], on: boolean) {
		const before = this.songs
		const change = on ? songs.filter((s) => !this.has(s)) : before.filter((x) => songs.some((s) => sameSong(x, s)))
		if (!change.length) return
		this.songs = on ? [...change, ...before] : before.filter((x) => !change.includes(x))
		try {
			await api(on ? 'star' : 'unstar', { id: change.map((x) => x.id) })
			this.remember()
			if (downloads.collections.some((c) => c.id === 'liked')) downloads.sync('liked', this.songs)
			on ? toast(t('Aggiunto ai brani che ti piacciono')) : toast(t('Rimosso dai brani che ti piacciono'), { label: t('Annulla|undo'), run: () => this.setLiked(change, true) })
		} catch {
			this.songs = before
			toast(t('Non è stato possibile salvare'))
		}
	}
}

const songKey = (s: Song) => `${s.title.toLowerCase()}|${s.artist ?? ''}`
const sameSong = (a: Song, b: Song) => a.id === b.id || (songKey(a) === songKey(b) && Math.abs((a.duration ?? 0) - (b.duration ?? 0)) <= 2)

export const library = new Library()

/** One of the user's own playlists: not Deezer's ("dp-"), not a mix ("mx-"), not
 *  another user's (a public one, or opened from a share link). */
export const isOwn = (p: Pick<Playlist, 'id' | 'owner'>) => !p.id.startsWith('dp-') && !isMix(p.id) && (!p.owner || !me.name || p.owner === me.name)
