import { coverUrl, streamUrl, type Album, type Playlist, type Song } from './subsonic.ts'
import { qualityParams, settings } from './settings.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'

/* L'offline, come in Navify (DownloadManager.swift): si scaricano album,
 * playlist e "Brani che ti piacciono", con copertine e dati accanto ai file;
 * senza rete l'app parte lo stesso e mostra solo quello che c'e' sul telefono.
 *
 * I file stanno in Cache Storage (AUDIO) sotto /app/scaricati/<id>; il
 * service worker (public/sw.js) li serve al posto di /rest/stream quando il
 * brano e' scaricato, con le richieste Range che l'audio di iOS pretende. I
 * dati (brani, raccolte) stanno in localStorage.
 *
 * ponytail: un brano per volta e nessuna ripresa a meta'; se l'app si
 * chiude durante un download, i brani mancanti si riscaricano al prossimo
 * "Scarica". Per migliaia di brani servirebbe una coda persistente. */

export const AUDIO = 'yg-music-audio'
export const COVERS = 'yg-music-copertine'
const META = 'yg-music:scaricati'
export const audioKey = (id: string) => `/app/scaricati/${encodeURIComponent(id)}`

export type Collection = { id: string; kind: 'album' | 'playlist' | 'liked'; title: string; subtitle: string; coverArt?: string; songIds: string[] }
type Target = { kind: 'album'; value: Album } | { kind: 'playlist'; value: Playlist } | { kind: 'liked' }

class Downloads {
	collections = $state<Collection[]>([])
	songs = $state<Record<string, Song>>({})
	/** brani con il file gia' sul telefono */
	ids = $state(new Set<string>())
	/** raccolte in corso: quanti fatti su quanti */
	progress = $state<Record<string, { done: number; total: number }>>({})
	private queue: Promise<void> = Promise.resolve()

	constructor() {
		try {
			const m = JSON.parse(localStorage.getItem(META) ?? 'null')
			if (m) {
				this.collections = m.collections ?? []
				this.songs = m.songs ?? {}
				this.ids = new Set(m.ids ?? [])
			}
		} catch {}
	}

	private persist() {
		try {
			localStorage.setItem(META, JSON.stringify({ collections: this.collections, songs: this.songs, ids: [...this.ids] }))
		} catch {}
	}

	/** Una raccolta scaricata (o in corso), o un brano scaricato. */
	has(id: string) {
		return this.collections.some((c) => c.id === id) || this.ids.has(id)
	}

	/** Album e playlist scaricati si aprono dal telefono, con o senza rete. */
	async album(id: string): Promise<Album | undefined> {
		const c = this.collections.find((x) => x.id === id && x.kind === 'album')
		if (!c || this.progress[id]) return
		const song = c.songIds.map((s) => this.songs[s]).filter((s): s is Song => !!s)
		return { id, name: c.title, artist: c.subtitle, artistId: song[0]?.artistId, coverArt: c.coverArt, song, songCount: song.length, duration: song.reduce((n, s) => n + (s.duration ?? 0), 0), year: song[0]?.year }
	}
	async playlist(id: string): Promise<Playlist | undefined> {
		// una playlist propria cambia spesso: con la rete si prende dal server
		if (navigator.onLine) return
		const c = this.collections.find((x) => x.id === id && x.kind === 'playlist')
		if (!c) return
		const entry = c.songIds.map((s) => this.songs[s]).filter((s): s is Song => !!s)
		return { id, name: c.title, owner: c.subtitle, coverArt: c.coverArt, entry, songCount: entry.length }
	}

	toggle(target: Target, songs: Song[]) {
		const id = target.kind === 'liked' ? 'liked' : target.value.id
		if (this.collections.some((c) => c.id === id)) return this.remove(id)
		const c: Collection =
			target.kind === 'liked'
				? { id, kind: 'liked', title: t('Brani che ti piacciono'), subtitle: '', songIds: [] }
				: target.kind === 'album'
					? { id, kind: 'album', title: target.value.name, subtitle: target.value.artist ?? '', coverArt: target.value.coverArt, songIds: [] }
					: { id, kind: 'playlist', title: target.value.name, subtitle: target.value.owner ?? '', coverArt: target.value.coverArt, songIds: [] }
		this.collections.push(c)
		this.sync(id, songs)
	}

	/** Porta una raccolta scaricata ad avere questi brani: scarica i nuovi,
	 *  toglie quelli usciti. "Brani che ti piacciono" si risincronizza cosi'. */
	sync(id: string, songs: Song[]) {
		const c = this.collections.find((x) => x.id === id)
		if (!c) return
		c.songIds = songs.map((s) => s.id)
		for (const s of songs) this.songs[s.id] = s
		this.persist()
		this.queue = this.queue.then(() => this.fetchAll(c, songs))
		this.queue.then(() => this.cleanup())
	}

	private async fetchAll(c: Collection, songs: Song[]) {
		// quello che iOS ha concesso non lo toglie per far spazio
		navigator.storage?.persist?.().catch(() => {})
		const cache = await caches.open(AUDIO)
		const missing = songs.filter((s) => !this.ids.has(s.id))
		if (!missing.length) return
		this.progress[c.id] = { done: songs.length - missing.length, total: songs.length }
		const covers = await caches.open(COVERS)
		if (c.coverArt) for (const size of [120, 300, 600]) covers.add(coverUrl(c.coverArt, size)).catch(() => {})
		let failed = 0
		for (const s of missing) {
			if (!this.collections.some((x) => x.id === c.id)) break // tolta nel frattempo
			try {
				const res = await fetch(streamUrl(s.id, qualityParams(settings.download)), { credentials: 'same-origin' })
				if (!res.ok) throw new Error(String(res.status))
				const blob = await res.blob()
				await cache.put(audioKey(s.id), new Response(blob, { headers: { 'content-type': res.headers.get('content-type') ?? 'audio/mpeg', 'content-length': String(blob.size) } }))
				covers.add(coverUrl(s.coverArt, 120)).catch(() => {})
				this.ids = new Set([...this.ids, s.id])
				this.persist()
			} catch {
				failed++
			}
			const p = this.progress[c.id]
			if (p) p.done++
		}
		delete this.progress[c.id]
		if (failed) toast(t('{0} brani non sono stati scaricati', failed))
	}

	remove(id: string) {
		this.collections = this.collections.filter((c) => c.id !== id)
		delete this.progress[id]
		this.persist()
		this.cleanup()
	}

	/** Toglie dal telefono i file che nessuna raccolta usa piu'. */
	private async cleanup() {
		const used = new Set(this.collections.flatMap((c) => c.songIds))
		const gone = [...this.ids].filter((id) => !used.has(id))
		if (!gone.length) return
		const cache = await caches.open(AUDIO)
		await Promise.all(gone.map((id) => cache.delete(audioKey(id))))
		this.ids = new Set([...this.ids].filter((id) => used.has(id)))
		for (const id of gone) delete this.songs[id]
		this.persist()
	}

	async clearAll() {
		this.collections = []
		this.ids = new Set()
		this.songs = {}
		this.progress = {}
		await caches.delete(AUDIO)
		await caches.delete(COVERS)
		this.persist()
	}
}

export const downloads = new Downloads()

/** Spazio occupato dall'app sul telefono, e quanto ne concede il browser. */
export async function usage(): Promise<{ used: number; quota: number } | undefined> {
	const e = await navigator.storage?.estimate?.()
	return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : undefined
}
