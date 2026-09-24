import { api, getPlaylists, getStarred, type Album, type Artist, type Playlist, type Song } from './subsonic.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import { downloads } from './offline.svelte.ts'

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
	loaded = $state(!!saved)
	private liked = $derived(new Set([...this.songs, ...this.albums, ...this.artists].map((x) => x.id)))

	async refresh() {
		const [starred, playlists] = await Promise.all([getStarred(), getPlaylists()])
		this.songs = starred.song
		this.albums = starred.album
		this.artists = starred.artist
		this.playlists = playlists
		this.loaded = true
		this.remember()
		// "Brani che ti piacciono" scaricato segue i cuori
		if (downloads.collections.some((c) => c.id === 'liked')) downloads.sync('liked', this.songs)
	}

	private remember() {
		try {
			localStorage.setItem(SAVED, JSON.stringify({ songs: this.songs, albums: this.albums, artists: this.artists, playlists: this.playlists }))
		} catch {}
	}

	async refreshPlaylists() {
		this.playlists = await getPlaylists()
		this.remember()
	}

	has(id: string) {
		return this.liked.has(id)
	}

	/** Salva o toglie; l'interfaccia cambia subito e torna indietro se il server dice no. */
	async toggle(item: { kind: 'song'; value: Song } | { kind: 'album'; value: Album } | { kind: 'artist'; value: Artist }) {
		const on = !this.has(item.value.id)
		const list = item.kind === 'song' ? 'songs' : item.kind === 'album' ? 'albums' : 'artists'
		const before = this[list]
		;(this[list] as (typeof item.value)[]) = on ? [item.value, ...before] : before.filter((x) => x.id !== item.value.id)
		const param = item.kind === 'song' ? 'id' : item.kind === 'album' ? 'albumId' : 'artistId'
		try {
			await api(on ? 'star' : 'unstar', { [param]: item.value.id })
			this.remember()
			if (item.kind === 'song' && downloads.collections.some((c) => c.id === 'liked')) downloads.sync('liked', this.songs)
			if (item.kind === 'song') toast(on ? t('Aggiunto ai brani che ti piacciono') : t('Rimosso dai brani che ti piacciono'))
			else if (item.kind === 'album') toast(on ? t('Aggiunto alla tua libreria') : t('Rimosso dalla tua libreria'))
			else toast(on ? t('Ora segui {0}', item.value.name) : t('Non segui più {0}', item.value.name))
		} catch {
			;(this[list] as (typeof item.value)[]) = before
			toast(t('Non è stato possibile salvare'))
		}
	}
}

export const library = new Library()
