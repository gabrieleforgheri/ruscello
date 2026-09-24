import { api, coverUrl, streamUrl, type Song } from './subsonic.ts'
import * as Q from './queue.ts'
import { t } from './i18n.ts'
import { qualityParams, streamQuality } from './settings.svelte.ts'
import type { Route } from './router.svelte.ts'

/* Il motore audio. Un solo <audio> per tutta la vita dell'app: su iPhone e'
 * cio' che permette di passare al brano dopo con lo schermo spento (cambiando
 * src dentro "ended"). Due elementi alternati darebbero il passaggio senza
 * pausa, ma iOS non lascia partire il secondo quando l'app e' in sottofondo.
 * Niente Web Audio per lo stesso motivo: iOS lo sospende in sottofondo.
 * La coda e le sue regole sono in queue.ts. */

/** Da dove e' partita la riproduzione: la riga "In riproduzione da" e il
 *  bottone verde di quella pagina, che diventa pausa invece di ricominciare. */
export type Context = { kind: 'album' | 'playlist' | 'artist' | 'liked' | 'search' | 'genre' | 'queue'; title: string; id?: string }
export type Sleep = { minutes: number; at: number } | { endOfTrack: true }

const SAVED = 'yg-music:sessione'

/** Il file di un brano, nella qualita' della rete in uso. Se il brano e'
 *  scaricato lo stesso indirizzo lo serve il service worker dal telefono
 *  (public/sw.js), anche senza rete. */
const sourceFor = (song: Song): string => streamUrl(song.id, qualityParams(streamQuality()))

class Player {
	q = $state<Q.Queue>(Q.empty())
	context = $state<Context>()
	repeat = $state<Q.Repeat>('off')
	playing = $state(false)
	buffering = $state(false)
	time = $state(0)
	duration = $state(0)
	sleep = $state<Sleep>()
	/** AirPlay: il selettore c'e' solo in Safari. */
	airplay = $state(false)
	/** Il volume (solo sul computer: su iPhone lo decidono i tasti del telefono). */
	volume = $state(Number(localStorage.getItem('yg-music:volume') ?? 1))
	muted = $state(false)

	current = $derived(Q.current(this.q)?.song)
	upcoming = $derived(Q.upcoming(this.q))

	readonly audio = new Audio()
	private sleepTimer?: ReturnType<typeof setTimeout>
	private lastSave = 0

	constructor() {
		const a = this.audio
		a.preload = 'auto'
		a.volume = this.volume
		a.setAttribute('x-webkit-airplay', 'allow')
		// playbackState tiene allineato il tasto della schermata di blocco
		a.addEventListener('playing', () => {
			this.playing = true
			this.buffering = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'
			this.report('playing')
		})
		a.addEventListener('pause', () => {
			this.playing = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'
			if (!a.ended) this.report('paused')
			this.save(true)
		})
		a.addEventListener('seeked', () => this.report(a.paused ? 'paused' : 'playing'))
		a.addEventListener('waiting', () => {
			this.buffering = true
		})
		a.addEventListener('timeupdate', () => {
			this.time = a.currentTime
			this.save()
		})
		a.addEventListener('durationchange', () => {
			if (Number.isFinite(a.duration) && a.duration > 0) this.duration = a.duration
			this.position()
		})
		a.addEventListener('ended', () => {
			this.report('stopped')
			this.ended()
		})
		// un brano che non si legge non deve fermare la coda
		a.addEventListener('error', () => {
			const trying = this.buffering
			this.buffering = false
			if (trying) this.next()
		})
		a.addEventListener('webkitplaybacktargetavailabilitychanged', ((e: Event & { availability: string }) => {
			this.airplay = e.availability === 'available'
		}) as EventListener)

		const ms = navigator.mediaSession
		if (ms) {
			ms.setActionHandler('play', () => this.play())
			ms.setActionHandler('pause', () => a.pause())
			ms.setActionHandler('previoustrack', () => this.previous())
			ms.setActionHandler('nexttrack', () => this.next())
			ms.setActionHandler('seekto', (d) => d.seekTime !== undefined && this.seek(d.seekTime))
		}
		this.restore()
	}

	/** Parte da `start` in una lista. Va chiamata da un tocco: la prima
	 *  riproduzione iOS la concede solo cosi'. */
	playList(songs: Song[], start = 0, context?: Context) {
		if (!songs.length) return
		this.context = context
		this.q = Q.start(songs, start, this.q.shuffle)
		this.load(true)
	}

	/** Il bottone shuffle delle intestazioni: tutto mescolato, dal primo. */
	playShuffled(songs: Song[], context?: Context) {
		if (!songs.length) return
		this.context = context
		this.q = Q.startShuffled(songs)
		this.load(true)
	}

	/** Il bottone verde di una pagina: se la coda viene da li', play/pausa. */
	playFrom(context: Context, songs: Song[]) {
		if (this.isFrom(context)) this.toggle()
		else this.playList(songs, 0, context)
	}

	isFrom(context: Context) {
		return this.context?.kind === context.kind && this.context.id === context.id
	}

	private load(autoplay: boolean, at = 0) {
		const song = this.current
		if (!song) return
		const a = this.audio
		this.time = at
		this.duration = song.duration ?? 0
		this.buffering = autoplay
		a.src = sourceFor(song)
		// il punto si puo' impostare solo quando il file dice quanto e' lungo
		if (at) a.addEventListener('loadedmetadata', () => (a.currentTime = at), { once: true })
		if (autoplay) this.play()
		this.announce(song, autoplay)
		this.save(true)
	}

	play() {
		// dopo una riapertura il brano c'e' ma il file no ancora
		if (!this.audio.src && this.current) return this.load(true, this.time)
		this.audio.play().catch(() => {
			this.buffering = false
		})
	}

	toggle() {
		if (this.audio.paused) this.play()
		else this.audio.pause()
	}

	private ended() {
		if (this.sleep && 'endOfTrack' in this.sleep) {
			this.setSleep(undefined)
			this.seek(0)
			return
		}
		if (this.repeat === 'one') {
			this.seek(0)
			this.play()
			return
		}
		this.advance(1, this.repeat)
	}

	/** Il tasto avanti ignora "ripeti brano" e passa comunque al dopo. */
	next() {
		this.advance(1, this.repeat === 'one' ? 'all' : this.repeat)
	}

	/** Come Spotify: oltre i 3 secondi riparte il brano, prima torna a quello di prima. */
	previous() {
		if (this.audio.currentTime > 3) this.seek(0)
		else this.advance(-1, this.repeat)
	}

	private advance(delta: 1 | -1, repeat: Q.Repeat) {
		const i = Q.step(this.q, delta, repeat)
		if (i === undefined) {
			// fine della coda: ci si ferma sull'ultimo brano, come Spotify
			this.audio.pause()
			this.seek(0)
			return
		}
		this.q = { ...this.q, index: i }
		this.load(true)
	}

	jump(key: number) {
		const i = this.q.list.findIndex((e) => e.key === key)
		if (i < 0) return
		this.q = { ...this.q, index: i }
		this.load(true)
	}

	seek(seconds: number) {
		this.time = seconds
		if (this.audio.src) this.audio.currentTime = seconds
		this.position()
	}

	setVolume(v: number) {
		this.volume = Math.min(1, Math.max(0, v))
		this.muted = this.volume === 0
		this.audio.volume = this.volume
		this.audio.muted = false
		try {
			localStorage.setItem('yg-music:volume', String(this.volume))
		} catch {}
	}

	toggleMute() {
		this.muted = !this.muted
		this.audio.muted = this.muted
	}

	toggleShuffle() {
		this.q = Q.setShuffle(this.q, !this.q.shuffle)
		this.save(true)
	}

	cycleRepeat() {
		this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off'
		this.save(true)
	}

	enqueue(songs: Song[], where: 'next' | 'last') {
		const wasEmpty = !this.current
		this.q = Q.enqueue(this.q, songs, where)
		if (wasEmpty) this.load(true)
		this.save(true)
	}

	remove(key: number) {
		this.q = Q.remove(this.q, key)
		this.save(true)
	}

	move(from: number, to: number) {
		this.q = Q.move(this.q, from, to)
		this.save(true)
	}

	clearUpcoming() {
		this.q = Q.clearUpcoming(this.q)
		this.save(true)
	}

	setSleep(sleep: { minutes: number } | { endOfTrack: true } | undefined) {
		clearTimeout(this.sleepTimer)
		if (sleep && 'minutes' in sleep) {
			this.sleep = { minutes: sleep.minutes, at: Date.now() + sleep.minutes * 60_000 }
			this.sleepTimer = setTimeout(() => {
				this.audio.pause()
				this.sleep = undefined
			}, sleep.minutes * 60_000)
		} else this.sleep = sleep
	}

	/** Schermata di blocco e "sto ascoltando" su Ruscello. */
	private announce(song: Song, playing: boolean) {
		if (navigator.mediaSession) {
			const art = coverUrl(song.coverArt, 512)
			navigator.mediaSession.metadata = new MediaMetadata({
				title: song.title,
				artist: song.artist ?? '',
				album: song.album ?? '',
				artwork: art ? [{ src: new URL(art, location.href).href, sizes: '512x512', type: 'image/jpeg' }] : []
			})
		}
		if (playing) api('scrobble', { id: song.id, submission: 'false' }).catch(() => {})
	}

	/** Al server, a che punto e' e se suona (OpenSubsonic reportPlayback): cosi'
	 *  un ascolto conta per quanto e' stato davvero ascoltato, pause escluse, e
	 *  a fine brano subito (listens.ts). Prima il server sapeva solo quando un
	 *  brano partiva, e lo contava alla sua fine teorica anche se era in pausa. */
	private report(state: 'playing' | 'paused' | 'stopped') {
		const song = this.current
		if (song) api('reportPlayback', { mediaId: song.id, mediaType: 'song', positionMs: Math.round(this.audio.currentTime * 1000), state }).catch(() => {})
	}

	/** La barra del tempo sulla schermata di blocco. */
	private position() {
		const d = this.duration
		if (!navigator.mediaSession?.setPositionState || !d) return
		try {
			navigator.mediaSession.setPositionState({ duration: d, position: Math.min(this.time, d), playbackRate: 1 })
		} catch {}
	}

	showAirPlay() {
		;(this.audio as HTMLAudioElement & { webkitShowPlaybackTargetPicker?: () => void }).webkitShowPlaybackTargetPicker?.()
	}

	/** Come Navify: chiudendo l'app si ricorda la coda e il punto; alla
	 *  riapertura il mini player ricompare in pausa, dov'era. */
	private save(force = false) {
		if (!force && Date.now() - this.lastSave < 4000) return
		this.lastSave = Date.now()
		try {
			if (!this.current) localStorage.removeItem(SAVED)
			else localStorage.setItem(SAVED, JSON.stringify({ q: this.q, context: this.context, repeat: this.repeat, time: this.time }))
		} catch {}
	}

	private restore() {
		try {
			const s = JSON.parse(localStorage.getItem(SAVED) ?? 'null')
			if (!s?.q?.list?.length) return
			// chiavi nuove, cosi' non si scontrano con quelle create da qui in poi;
			// la stessa voce in list e source resta lo stesso oggetto
			const seen = new Map<number, Q.Entry>()
			const fresh = (e: Q.Entry) => seen.get(e.key) ?? seen.set(e.key, Q.entry(e.song, e.manual)).get(e.key)!
			this.q = { ...s.q, list: s.q.list.map(fresh), source: s.q.source.map(fresh) }
			this.context = s.context
			this.repeat = s.repeat ?? 'off'
			this.time = s.time ?? 0
			this.duration = this.current?.duration ?? 0
			if (this.current) this.announce(this.current, false)
		} catch {}
	}
}

export const player = new Player()

/** "In riproduzione da…": il tipo della sorgente, sopra il suo nome. */
export function contextLabel(c?: Context): string {
	switch (c?.kind) {
		case 'album': return t('In riproduzione dall\'album')
		case 'playlist': return t('In riproduzione dalla playlist')
		case 'artist': return t('In riproduzione dall\'artista')
		case 'liked': return t('In riproduzione dalla tua libreria')
		case 'search': return t('In riproduzione dalla ricerca')
		case 'genre': return t('In riproduzione dal genere')
		default: return t('In riproduzione')
	}
}

/** La pagina da cui e' partita la riproduzione, se ce n'e' una. */
export function contextRoute(c?: Context): Route | undefined {
	if (!c?.id) return
	if (c.kind === 'album' || c.kind === 'playlist' || c.kind === 'artist' || c.kind === 'genre') return { name: c.kind, id: c.id }
	if (c.kind === 'liked') return { name: 'liked' }
}
