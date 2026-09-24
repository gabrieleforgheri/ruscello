import { api, coverUrl, streamUrl, type Song } from './subsonic.ts'

/* Il motore audio. Un solo <audio> per tutta la vita dell'app: su iPhone e'
 * cio' che permette di passare al brano dopo con lo schermo spento (cambiando
 * src dentro "ended"). Due elementi alternati darebbero il passaggio senza
 * pausa, ma iOS non lascia partire il secondo quando l'app e' in sottofondo.
 * Niente Web Audio per lo stesso motivo: iOS lo sospende in sottofondo. */

class Player {
	queue = $state<Song[]>([])
	index = $state(0)
	playing = $state(false)
	buffering = $state(false)
	time = $state(0)
	duration = $state(0)
	current = $derived(this.queue[this.index] as Song | undefined)
	/** Da dove e' partita la coda ("album:12"): il bottone verde di quella
	 *  pagina diventa pausa, come in Spotify, invece di ricominciare. */
	context = $state<string>()
	/** AirPlay: il selettore c'e' solo in Safari. */
	airplay = $state(false)

	readonly audio = new Audio()

	constructor() {
		const a = this.audio
		a.preload = 'auto'
		a.setAttribute('x-webkit-airplay', 'allow')
		// playbackState tiene allineato il tasto della schermata di blocco
		a.addEventListener('playing', () => {
			this.playing = true
			this.buffering = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'
		})
		a.addEventListener('pause', () => {
			this.playing = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'
		})
		a.addEventListener('waiting', () => (this.buffering = true))
		a.addEventListener('timeupdate', () => (this.time = a.currentTime))
		a.addEventListener('durationchange', () => (this.duration = Number.isFinite(a.duration) ? a.duration : (this.current?.duration ?? 0)))
		a.addEventListener('ended', () => this.next(true))
		a.addEventListener('error', () => (this.buffering = false))
		a.addEventListener('webkitplaybacktargetavailabilitychanged', ((e: Event & { availability: string }) => {
			this.airplay = e.availability === 'available'
		}) as EventListener)

		const ms = navigator.mediaSession
		if (ms) {
			ms.setActionHandler('play', () => this.play())
			ms.setActionHandler('pause', () => a.pause())
			ms.setActionHandler('previoustrack', () => this.previous())
			ms.setActionHandler('nexttrack', () => this.next())
			ms.setActionHandler('seekto', (d) => d.seekTime !== undefined && (a.currentTime = d.seekTime))
		}
	}

	/** Parte da `start` in una lista (un album, una playlist). Va chiamata da
	 *  un tocco: la prima riproduzione iOS la concede solo cosi'. */
	playList(songs: Song[], start = 0, context?: string) {
		this.context = context
		this.queue = songs
		this.index = start
		this.load(true)
	}

	private load(autoplay: boolean) {
		const song = this.current
		if (!song) return
		this.time = 0
		this.duration = song.duration ?? 0
		this.buffering = autoplay
		this.audio.src = streamUrl(song.id)
		if (autoplay) this.play()
		this.announce(song)
	}

	play() {
		this.audio.play().catch(() => (this.buffering = false))
	}

	toggle() {
		if (this.audio.paused) this.play()
		else this.audio.pause()
	}

	/** `ended` arriva alla fine di un brano: dopo l'ultimo ci si ferma. */
	next(ended = false) {
		if (this.index + 1 < this.queue.length) {
			this.index++
			this.load(true)
		} else if (ended) {
			this.playing = false
			this.audio.currentTime = 0
		}
	}

	/** Come Spotify: oltre i 3 secondi riparte il brano, prima torna a quello di prima. */
	previous() {
		if (this.audio.currentTime > 3 || this.index === 0) this.audio.currentTime = 0
		else {
			this.index--
			this.load(true)
		}
	}

	seek(seconds: number) {
		this.audio.currentTime = seconds
	}

	/** Schermata di blocco e "sto ascoltando" su Ruscello. */
	private announce(song: Song) {
		if (navigator.mediaSession) {
			const art = coverUrl(song.coverArt, 512)
			navigator.mediaSession.metadata = new MediaMetadata({
				title: song.title,
				artist: song.artist ?? '',
				album: song.album ?? '',
				artwork: art ? [{ src: new URL(art, location.href).href, sizes: '512x512', type: 'image/jpeg' }] : []
			})
		}
		api('scrobble', { id: song.id, submission: 'false' }).catch(() => {})
	}

	showAirPlay() {
		;(this.audio as HTMLAudioElement & { webkitShowPlaybackTargetPicker?: () => void }).webkitShowPlaybackTargetPicker?.()
	}
}

export const player = new Player()
