import { aheadUrl, coverUrl, isAudio, type Album, type Playlist, type Song } from './subsonic.ts'
import { mayDownload, qualityParams, settings } from './settings.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
// the name only: prefetch.ts imports this module
const AHEAD = 'yg-music-prossimi'

/* L'offline, come in Navify (DownloadManager.swift): si scaricano album,
 * playlist e "Brani che ti piacciono", con copertine e dati accanto ai file;
 * senza rete l'app parte lo stesso e mostra solo quello che c'e' sul telefono.
 *
 * I file stanno in Cache Storage (AUDIO) sotto /app/scaricati/<id>; il
 * service worker (public/sw.js) li serve al posto di /rest/stream quando il
 * brano e' scaricato, con le richieste Range che l'audio di iOS pretende. I
 * dati (brani, raccolte) stanno in localStorage.
 *
 * Come Spotify: la raccolta compare subito fra gli scaricati, il tasto mostra
 * l'avanzamento e dentro ogni brano dice se e' scaricato, in attesa o in
 * download (prima diventava "scaricata" subito, senza dire niente). Se l'app
 * si chiude a meta', alla riapertura il download riprende da dove era.
 *
 * ponytail: un brano per volta; per migliaia di brani servirebbe una coda
 * in parallelo. */

export const AUDIO = 'yg-music-audio'
export const COVERS = 'yg-music-copertine'
const META = 'yg-music:scaricati'
export const audioKey = (id: string) => `/app/scaricati/${encodeURIComponent(id)}`

export type DownloadState = 'none' | 'downloading' | 'partial' | 'done'
export type Collection = { id: string; kind: 'album' | 'playlist' | 'liked'; title: string; subtitle: string; coverArt?: string; songIds: string[] }
type Target = { kind: 'album'; value: Album } | { kind: 'playlist'; value: Playlist } | { kind: 'liked' }

class Downloads {
	collections = $state<Collection[]>([])
	songs = $state<Record<string, Song>>({})
	/** brani con il file gia' sul telefono */
	ids = $state(new Set<string>())
	/** raccolte in corso: quanti fatti su quanti */
	progress = $state<Record<string, { done: number; total: number }>>({})
	/** il brano che si sta scaricando adesso */
	active = $state<string | null>(null)
	/** i brani delle raccolte in corso: quelli non ancora sul telefono sono in attesa */
	pending = $derived(new Set(this.collections.filter((c) => this.progress[c.id]).flatMap((c) => c.songIds)))
	private queue: Promise<void> = Promise.resolve()
	private waitingToast = false

	/** Back on Wi-Fi (or allowed on mobile data): the downloads left halfway go on. */
	resumeDownloads() {
		if (!mayDownload()) return
		this.waitingToast = false
		for (const c of this.collections) if (this.state(c.id) === 'partial') this.sync(c.id, this.stored(c))
	}
	/** Cresce a ogni "togli": un download partito prima si ferma anche se la
	 *  raccolta torna subito (annulla e riscarica), invece di continuare senza avanzamento. */
	private runs: Record<string, number> = {}

	constructor() {
		try {
			const m = JSON.parse(localStorage.getItem(META) ?? 'null')
			if (m) {
				this.collections = m.collections ?? []
				this.songs = m.songs ?? {}
				this.ids = new Set(m.ids ?? [])
			}
		} catch {}
		// un download interrotto (app chiusa a meta') riprende da solo
		setTimeout(() => navigator.onLine && this.resumeDownloads(), 3000)
	}

	private stored(c: Collection) {
		return c.songIds.map((id) => this.songs[id]).filter((s): s is Song => !!s)
	}

	private persist() {
		try {
			localStorage.setItem(META, JSON.stringify({ collections: this.collections, songs: this.songs, ids: [...this.ids] }))
		} catch {}
	}

	/** Una raccolta scaricata tutta, o un brano scaricato. */
	has(id: string) {
		return this.state(id) === 'done' || this.ids.has(id)
	}

	/** partial: chiesta ma non finita, e non in corso (app chiusa, brani non riusciti). */
	state(id: string): DownloadState {
		const c = this.collections.find((x) => x.id === id)
		if (!c) return 'none'
		if (this.progress[id]) return 'downloading'
		return c.songIds.every((s) => this.ids.has(s)) ? 'done' : 'partial'
	}

	/** Lo stato di un brano, per la sua riga. */
	songState(id: string): 'done' | 'downloading' | 'queued' | undefined {
		if (this.ids.has(id)) return 'done'
		if (this.active === id) return 'downloading'
		if (this.pending.has(id)) return 'queued'
	}

	/** Da 0 a 1, per il cerchio del tasto. */
	fraction(id: string) {
		const p = this.progress[id]
		if (p) return p.total ? p.done / p.total : 0
		const c = this.collections.find((x) => x.id === id)
		return c?.songIds.length ? c.songIds.filter((s) => this.ids.has(s)).length / c.songIds.length : 0
	}

	/** La voce "download" nei menu, secondo lo stato. */
	action(id: string): { icon: 'download' | 'downloaded'; label: string; accent: boolean } {
		const s = this.state(id)
		if (s === 'done') return { icon: 'downloaded', label: t('Rimuovi download'), accent: true }
		if (s === 'downloading') return { icon: 'download', label: t('Annulla download ({0}%)', Math.round(this.fraction(id) * 100)), accent: true }
		if (s === 'partial') return { icon: 'download', label: t('Riprendi download'), accent: false }
		return { icon: 'download', label: t('Scarica'), accent: false }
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

	/** Il tasto: scarica, annulla mentre scarica, riprende se e' a meta', toglie se e' finito. */
	toggle(target: Target, songs: Song[]) {
		const id = target.kind === 'liked' ? 'liked' : target.value.id
		const state = this.state(id)
		if (state === 'partial') return this.sync(id, songs.length ? songs : this.stored(this.collections.find((c) => c.id === id)!))
		if (state !== 'none') return this.remove(id)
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
		const run = this.runs[c.id] ?? 0
		const live = () => (this.runs[c.id] ?? 0) === run && this.collections.some((x) => x.id === c.id)
		const missing = songs.filter((s) => !this.ids.has(s.id))
		if (!missing.length) return
		this.progress[c.id] = { done: songs.length - missing.length, total: songs.length }
		if (missing.length === songs.length) toast(t('Download di {0} iniziato', c.title))
		const covers = await caches.open(COVERS)
		if (c.coverArt) for (const size of [120, 300, 600]) covers.add(coverUrl(c.coverArt, size)).catch(() => {})
		let failed = 0
		for (const s of missing) {
			if (!live()) break // tolta nel frattempo
			// on mobile data without permission: stop here, resumeDownloads() goes on with Wi-Fi
			if (!mayDownload()) {
				delete this.progress[c.id]
				if (!this.waitingToast) toast(t('I download ripartono con il Wi-Fi'))
				this.waitingToast = true
				this.active = null
				return
			}
			this.active = s.id
			try {
				const res = await fetch(aheadUrl(s.id, qualityParams(settings.download)), { credentials: 'same-origin' })
				if (!isAudio(res)) throw new Error(String(res.status))
				const blob = await res.blob()
				await cache.put(audioKey(s.id), new Response(blob, { headers: { 'content-type': res.headers.get('content-type') ?? 'audio/mpeg', 'content-length': String(blob.size) } }))
				covers.add(coverUrl(s.coverArt, 120)).catch(() => {})
				this.ids = new Set([...this.ids, s.id])
				this.persist()
			} catch {
				failed++
			}
			this.active = null
			const p = this.progress[c.id]
			if (p) p.done++
		}
		if (!live()) return
		delete this.progress[c.id]
		if (failed) toast(t('{0} brani non sono stati scaricati: tocca di nuovo il tasto per riprovare', failed))
		else toast(t('{0} scaricato', c.title))
	}

	remove(id: string) {
		this.runs[id] = (this.runs[id] ?? 0) + 1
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
		await caches.delete(AHEAD)
		this.persist()
	}
}

export const downloads = new Downloads()

/** Spazio occupato dall'app sul telefono, e quanto ne concede il browser. */
export async function usage(): Promise<{ used: number; quota: number } | undefined> {
	const e = await navigator.storage?.estimate?.()
	return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : undefined
}

// Wi-Fi again (Android says so), or back online: resume
;(navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener('change', () => downloads.resumeDownloads())
addEventListener('online', () => downloads.resumeDownloads())
