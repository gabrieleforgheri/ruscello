import { api, coverUrl, streamUrl, type Song } from './subsonic.ts'
import { crossfadeOk } from './crossfade.ts'
import * as Q from './queue.ts'
import { blocked } from './explicit.svelte.ts'
import { isPrivate } from './private.svelte.ts'
import { isHiddenIn } from './hidden.svelte.ts'
import { t } from './i18n.ts'
import { toast } from './toast.svelte.ts'
import { aheadCount, qualityParams, settings, streamQuality } from './settings.svelte.ts'
import { normalizeFactor } from './normalize.ts'
import { prefetch, stopPrefetch, warm, warmth } from './prefetch.ts'
import { downloads } from './offline.svelte.ts'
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
/** The server answers: a song that does not load is the song, not the network. */
const serverUp = () => (navigator.onLine ? fetch('/rest/ping', { cache: 'no-store' }).then((r) => r.ok, () => false) : Promise.resolve(false))

const sourceFor = (song: Song): string => streamUrl(song.id, qualityParams(streamQuality())) + (isPrivate() ? '&privata=1' : '')

/** Seconds ahead the crossfade's second element waits, paused and buffered, for the song to reach it. */
const LEAD = 1.5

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
	/** Connect (connect.svelte.ts): la musica suona su un altro dispositivo.
	 *  Allora qui la coda e il tempo sono una copia della sua, l'audio e' fermo,
	 *  e i comandi vanno a lui. */
	remote = $state<{ id: string; name: string; kind: string }>()
	/** Lo imposta connect.svelte.ts: manda un comando al dispositivo remoto. */
	sendRemote?: (command: string, value?: unknown) => void
	/** In a Jam as a guest (jam.svelte.ts): songs played or queued go to the Jam instead */
	jamTake?: (songs: Song[]) => boolean
	/** In a Jam as a guest: transport commands go to the Jam; true = handled there */
	jamControl?: (name: string, value?: number) => boolean
	/** Crescono a ogni salto nel brano e a ogni play o pausa dell'audio:
	 *  Connect lo dice agli altri (playing da solo non basta: in copia di un
	 *  altro dispositivo e' gia' vero quando qui si riprende la musica). */
	seeks = $state(0)
	audioEvents = $state(0)
	private remoteClock = { position: 0, at: 0, playing: false }
	/** Quando qui e' partita la musica: per qualche secondo Connect non la
	 *  cede a un elenco arrivato prima che il server sapesse di noi. */
	startedAt = 0

	current = $derived(Q.current(this.q)?.song)
	/** Smart Shuffle: solo su playlist (non i mix) e "Brani che ti piacciono", da
	 *  15 brani, come Spotify. `q.smart` resta acceso come lo shuffle: una sorgente
	 *  dove non vale suona in casuale normale, la prossima dove vale torna smart. */
	smartOk = $derived(
		!!this.context?.id && (this.context.kind === 'liked' || (this.context.kind === 'playlist' && !this.context.id.startsWith('mx-'))) && this.q.source.length >= 15
	)
	smart = $derived(this.q.shuffle && !!this.q.smart && this.smartOk)
	/** Il brano in corso e' un consiglio dello Smart Shuffle (la stellina, "+" e "-"). */
	suggested = $derived(!!Q.current(this.q)?.suggested)
	upcoming = $derived(Q.upcoming(this.q))

	readonly audio = new Audio()
	/** Crossfade, like Spotify's (owner 12/12/2026): the last seconds of a song go on in this second
	 *  element, fading out, while `audio` already plays the next one, fading in. The tail asks the
	 *  file with `ahead=1`, never a listen. Not on the iPhone web app (crossfade.ts). */
	private tail?: HTMLAudioElement
	/** 0–1 of the next song's fade in, multiplied into the volume */
	private fade = 1
	private fading = false
	private fadeTimer?: ReturnType<typeof setInterval>
	/** ReplayGain of the song playing, for volume normalization; undefined until known */
	private gain: number | undefined
	private sleepTimer?: ReturnType<typeof setTimeout>
	private lastSave = 0

	constructor() {
		const a = this.audio
		a.preload = 'auto'
		a.volume = this.volume
		a.setAttribute('x-webkit-airplay', 'allow')
		// the switch and the level in Settings take effect at once
		$effect.root(() => {
			$effect(() => {
				void settings.normalize
				void settings.loudness
				this.applyVolume()
			})
		})
		// playbackState e position() tengono allineati tasto e barra della schermata di blocco:
		// Chrome fa avanzare la barra da sola dall'ultima posizione data, pause comprese
		a.addEventListener('playing', () => {
			this.playing = true
			this.buffering = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'
			this.position()
			this.audioEvents++
			this.report('playing')
		})
		a.addEventListener('pause', () => {
			this.playing = false
			if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'
			this.position()
			if (!a.ended) this.report('paused')
			if (!this.remote) this.audioEvents++
			this.save(true)
		})
		a.addEventListener('seeked', () => this.report(a.paused ? 'paused' : 'playing'))
		a.addEventListener('waiting', () => {
			this.buffering = true
		})
		a.addEventListener('timeupdate', () => {
			this.time = a.currentTime
			this.save()
			this.maybeCrossfade()
		})
		a.addEventListener('durationchange', () => {
			if (Number.isFinite(a.duration) && a.duration > 0) this.duration = a.duration
			this.position()
		})
		a.addEventListener('ended', () => {
			this.report('stopped')
			this.ended()
		})
		a.addEventListener('error', () => {
			if (this.buffering) void this.unreadable(a.error?.code === MediaError.MEDIA_ERR_NETWORK)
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
		// the next songs on the phone (prefetch.ts), a few seconds after the
		// current one starts so they do not take bandwidth from its buffer
		let wait: ReturnType<typeof setTimeout> | undefined
		let last = ''
		$effect.root(() => {
			$effect(() => {
				const next = this.nextSongs(aheadCount())
				const key = [this.current?.id, ...next.map((s) => s.id)].join()
				clearTimeout(wait)
				if (key !== last) stopPrefetch()
				if (!this.playing || this.remote || key === last) return
				wait = setTimeout(() => {
					last = key
					prefetch(this.current?.id, next)
				}, 5000)
			})
		})
		// in copia di un altro dispositivo il tempo avanza da se'
		setInterval(() => {
			const c = this.remoteClock
			if (this.remote && c.playing) this.time = Math.min(this.duration || Infinity, c.position + (Date.now() - c.at) / 1000)
		}, 500)
	}

	/** Parte da `start` in una lista. Va chiamata da un tocco: la prima
	 *  riproduzione iOS la concede solo cosi'. */
	playList(songs: Song[], start = 0, context?: Context) {
		if (!songs.length) return
		if (this.jamTake?.(songs.slice(start, start + 1))) return
		this.context = context
		this.q = { ...Q.start(songs, start, this.q.shuffle), smart: this.q.smart }
		if (this.smart) this.suggest()
		if (this.remote) return this.sendSession(true)
		this.load(true)
	}

	/** Il bottone shuffle delle intestazioni: tutto mescolato, dal primo. */
	playShuffled(songs: Song[], context?: Context) {
		if (!songs.length) return
		if (this.jamTake?.(songs.slice(0, 1))) return
		this.context = context
		this.q = { ...Q.startShuffled(songs), smart: this.q.smart }
		if (this.smart) this.suggest()
		if (this.remote) return this.sendSession(true)
		this.load(true)
	}

	/** Tutta una lista, come il bottone verde di Spotify: con lo shuffle
	 *  acceso parte da un brano a caso, non sempre dal primo (col primo fisso
	 *  e il resto mescolato, shuffle + play dava ogni volta la stessa canzone). */
	playAll(songs: Song[], context?: Context) {
		if (this.q.shuffle) this.playShuffled(songs, context)
		else this.playList(songs, 0, context)
	}

	/** Il bottone verde di una pagina: se la coda viene da li', play/pausa. */
	playFrom(context: Context, songs: Song[]) {
		if (this.isFrom(context)) this.toggle()
		else this.playAll(songs, context)
	}

	isFrom(context: Context) {
		return this.context?.kind === context.kind && this.context.id === context.id
	}

	/** `retry`: the same song trying again after a network error, not a new listen. */
	private load(autoplay: boolean, at = 0, retry = false): void {
		const song = this.current
		if (!song) return
		// explicit songs off for the account: on to the next one that may play, like Spotify
		// and the songs hidden in this album or playlist ("Hide song"); with no network,
		// like Spotify, only the downloaded ones: the others are not even tried
		// ponytail: not the songs ahead (prefetch.ts), their cache is async; a set of their ids if they matter
		const skip = (s: Song) => blocked(s) || isHiddenIn(this.context?.id, s.id) || (!navigator.onLine && !downloads.ids.has(s.id))
		if (autoplay && skip(song)) {
			const i = this.q.list.findIndex((e, j) => j > this.q.index && !skip(e.song))
			if (i < 0) {
				this.audio.pause()
				this.playing = false
				if (!navigator.onLine) toast(t('Non sei in linea'))
				return
			}
			this.q = { ...this.q, index: i }
			return this.load(true, 0)
		}
		const a = this.audio
		this.time = at
		this.duration = song.duration ?? 0
		this.buffering = autoplay
		this.loadGain(song)
		a.src = sourceFor(song)
		if (autoplay) this.startedAt = Date.now()
		// il punto si puo' impostare solo quando il file dice quanto e' lungo
		if (at) a.addEventListener('loadedmetadata', () => (a.currentTime = at), { once: true })
		if (autoplay) this.play()
		if (retry) return
		warm(this.nextSongs(warmth.ahead))
		this.announce(song, autoplay)
		this.save(true)
	}

	/** The song could not be read. Like Spotify it never moves on by itself (with weak
	 *  Wi-Fi or while switching Wi-Fi/data the queue ran through one song a second): with
	 *  the network coming and going it stays loading and starts again from where it was;
	 *  with no network, or a real server error, it stops there with a notice.
	 *  Same rules as PlayerEngine.unreadable in the native app. */
	private async unreadable(network: boolean) {
		const key = Q.current(this.q)?.key
		const stillHere = () => Q.current(this.q)?.key === key && this.playing && !!this.audio.error
		if (!network && (await serverUp())) return this.halt(t('Non è stato possibile riprodurre il brano'))
		// ponytail: 5 tries 2 s apart to decide there is no network; if a Wi-Fi/data switch
		// lasts longer and it stops for nothing, this is the number to raise
		for (let i = 0; i < 5; i++) {
			await new Promise((r) => setTimeout(r, 2000))
			if (!stillHere()) return
			if (await serverUp()) return this.load(true, this.time, true)
		}
		if (stillHere()) this.halt(t('Non sei in linea'))
	}

	/** Stopped on the current song, with the reason; Play tries it again. */
	private halt(message: string) {
		this.buffering = false
		this.playing = false
		if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'
		toast(message)
	}

	play() {
		if (this.remote) return this.sendRemote?.('play')
		this.startedAt = Date.now()
		// dopo una riapertura il brano c'e' ma il file no ancora
		if (!this.audio.src && this.current) return this.load(true, this.time)
		// il tasto cambia subito, non quando l'audio riparte davvero ("playing")
		this.playing = true
		this.audio.play().catch(() => {
			this.buffering = false
			this.playing = !this.audio.paused
		})
	}

	toggle() {
		if (this.jamControl?.(this.playing ? 'pause' : 'play')) return
		if (this.remote) return this.sendRemote?.(this.playing ? 'pause' : 'play')
		if (this.audio.paused) this.play()
		else (this.audio.pause(), this.fading && this.endFade())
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

	/** The songs that will play after this one on their own, at most `n`. */
	private nextSongs(n: number): Song[] {
		const out: Song[] = []
		if (this.repeat === 'one') return out
		let q = this.q
		while (out.length < n) {
			const i = Q.step(q, 1, this.repeat)
			if (i === undefined || i === this.q.index) break
			q = { ...q, index: i }
			out.push(q.list[i]!.song)
		}
		return out
	}

	/** Il tasto avanti ignora "ripeti brano" e passa comunque al dopo. */
	next() {
		if (this.fading) this.endFade()
		if (this.jamControl?.('next')) return
		if (this.remote) return this.sendRemote?.('next')
		this.advance(1, this.repeat === 'one' ? 'all' : this.repeat)
	}

	/** Come Spotify: oltre i 3 secondi riparte il brano, prima torna a quello di prima. */
	previous() {
		if (this.jamControl?.('previous')) return
		if (this.remote) return this.sendRemote?.('previous')
		if (this.audio.currentTime > 3) this.seek(0)
		else this.advance(-1, this.repeat)
	}

	private advance(delta: 1 | -1, repeat: Q.Repeat) {
		const i = Q.step(this.q, delta, repeat)
		if (i === undefined) {
			// end of the queue with nothing more (Autoplay off, offline or no answer): stop on the last song
			this.audio.pause()
			this.seek(0)
			return
		}
		this.q = { ...this.q, index: i }
		this.load(true)
	}

	jump(key: number) {
		if (this.jamControl?.('jump', key)) return
		const i = this.q.list.findIndex((e) => e.key === key)
		if (i < 0) return
		this.q = { ...this.q, index: i }
		if (this.remote) return this.sendSession(true)
		this.load(true)
	}

	seek(seconds: number) {
		if (this.jamControl?.('seek', seconds)) return
		if (this.remote) {
			this.remoteClock = { ...this.remoteClock, position: seconds, at: Date.now() }
			this.time = seconds
			return this.sendRemote?.('seek', seconds)
		}
		this.seeks++
		this.time = seconds
		if (this.audio.src) this.audio.currentTime = seconds
		this.position()
	}

	/** The volume knob times the song's normalization (a song's own loudness, like Spotify). */
	private applyVolume() {
		this.audio.volume = Math.min(1, this.volume * this.fade * (settings.normalize ? normalizeFactor(this.gain, settings.loudness) : 1))
	}

	/** Near the end of a song that goes on by itself to the next: the crossfade starts. Like Spotify
	 *  only for the automatic passage, not "next", "repeat one", the sleep timer's end of song. */
	private maybeCrossfade() {
		const x = settings.crossfade
		const a = this.audio
		if (!x || this.fading || this.remote || a.paused || !crossfadeOk || this.repeat === 'one' || (this.sleep && 'endOfTrack' in this.sleep)) return
		const d = a.duration
		// the tail gets ready LEAD seconds ahead, then starts when the song reaches it
		if (!Number.isFinite(d) || d < x * 3 + LEAD || a.currentTime < d - x - LEAD) return
		if (Q.step(this.q, 1, this.repeat) === undefined) return
		const song = this.current
		if (!song) return
		this.fading = true
		// a new element each time: listeners of a fade that never started cannot fire in the next one
		const tail = (this.tail = new Audio())
		tail.preload = 'auto'
		tail.src = sourceFor(song) + '&ahead=1'
		tail.volume = a.volume
		tail.muted = a.muted
		const target = Math.min(d - 0.5, a.currentTime + LEAD)
		const key = Q.current(this.q)?.key
		const gone = () => !this.fading || Q.current(this.q)?.key !== key || a.ended || a.paused
		// paused at the moment to come, buffered: no seek while it plays, which was a gap in the
		// sound (owner 12/12/2026: "uno stacco della canzone" when the fade started)
		tail.addEventListener('loadedmetadata', () => (tail.currentTime = target), { once: true })
		tail.addEventListener(
			'seeked',
			() => {
				this.fadeTimer = setInterval(() => {
					if (gone()) return this.endFade()
					if (a.currentTime < target - 0.01) return
					clearInterval(this.fadeTimer)
					tail.play().catch(() => this.endFade())
				}, 5)
			},
			{ once: true }
		)
		tail.addEventListener(
			'playing',
			() => {
				// too late: the song already ended and went on by itself, or the user moved
				if (gone()) return this.endFade()
				// the tail plays the same moment: now the main element goes to the next song
				const start = performance.now()
				const length = Math.max(0.5, d - tail.currentTime) * 1000
				const top = tail.volume
				this.fade = 0
				this.advance(1, this.repeat)
				// a timer, not requestAnimationFrame: that stops with the screen off and the next song would stay silent
				this.fadeTimer = setInterval(() => {
					const k = Math.min(1, (performance.now() - start) / length)
					tail.volume = top * (1 - k)
					this.fade = k
					this.applyVolume()
					if (k >= 1 || !this.fading) this.endFade()
				}, 50)
				tail.addEventListener('ended', () => this.endFade(), { once: true })
			},
			{ once: true }
		)
		// the tail could not load (network): the song simply ends as before
		tail.addEventListener('error', () => this.endFade(), { once: true })
		tail.load()
	}

	private endFade() {
		clearInterval(this.fadeTimer)
		this.tail?.pause()
		this.tail?.removeAttribute('src')
		this.fading = false
		this.fade = 1
		this.applyVolume()
	}

	/** The ReplayGain of the song that starts: from its list, else asked once (getSong gain=1). */
	private loadGain(song: Song) {
		this.gain = song.replayGain?.trackGain
		this.applyVolume()
		if (this.gain !== undefined || !settings.normalize) return
		api<{ song: Song }>('getSong', { id: song.id, gain: 1 })
			.then((r) => {
				if (this.current?.id !== song.id) return
				this.gain = r.song.replayGain?.trackGain
				this.applyVolume()
			})
			.catch(() => {})
	}

	setVolume(v: number) {
		this.volume = Math.min(1, Math.max(0, v))
		this.muted = this.volume === 0
		this.applyVolume()
		this.audio.muted = false
		try {
			localStorage.setItem('yg-music:volume', String(this.volume))
		} catch {}
	}

	toggleMute() {
		this.muted = !this.muted
		this.audio.muted = this.muted
	}

	/** Come Spotify: casuale, poi smart (dove vale), poi spento. `smartOk` e'
	 *  per il tasto nella testata di una pagina che non sta suonando: lo smart
	 *  resta scelto e parte con quella pagina. */
	toggleShuffle(smartOk = this.smartOk) {
		if (!this.q.shuffle) this.q = Q.setShuffle(this.q, true)
		else if (smartOk && !this.q.smart) {
			this.q = { ...this.q, smart: true }
			if (this.smart) this.suggest()
		} else this.q = { ...Q.setShuffle(this.q, false), smart: false }
		this.changed()
	}

	/** I consigli del server (src/mixes.ts) fra i brani ancora da suonare. Se
	 *  intanto la sorgente e' cambiata non servono piu'. */
	private async suggest() {
		const id = this.context!.id!
		const first = this.q.source[0]?.key
		const same = () => this.smart && this.context?.id === id && this.q.source[0]?.key === first
		const res = await fetch(`/app/api/smart/${encodeURIComponent(id)}`, { credentials: 'same-origin' }).catch(() => undefined)
		const songs = res?.ok ? ((await res.json().catch(() => undefined)) as { song?: Song[] } | undefined)?.song : undefined
		if (!same()) return
		if (!songs?.length) {
			toast(t('Consigli non disponibili'))
			this.q = { ...this.q, smart: false }
		} else this.q = Q.sprinkle(this.q, songs)
		this.changed()
	}

	/** Autoplay: similar songs after the end of the queue (lib/autoplay.svelte.ts). */
	addAutoplay(songs: Song[]) {
		this.q = Q.autoplay(this.q, songs)
		this.changed()
	}

	/** Altri consigli (i simili dopo un "+"): prima dei vecchi, nei prossimi posti. */
	addSuggestions(songs: Song[]) {
		const old = this.upcoming.filter((e) => e.suggested && !songs.some((s) => s.id === e.song.id)).map((e) => e.song)
		this.q = Q.sprinkle(this.q, [...songs, ...old])
		this.changed()
	}

	/** Un consiglio toccato in una pagina: parte lui, poi la sorgente in Smart Shuffle. */
	playSuggestion(song: Song, songs: Song[], context: Context) {
		this.context = context
		const q = Q.startShuffled(songs)
		this.q = { ...q, smart: true, list: [{ ...Q.entry(song), suggested: true }, ...q.list] }
		if (this.smart) this.suggest()
		if (this.remote) return this.sendSession(true)
		this.load(true)
	}

	/** Il "+" su un consiglio: ora e' della sorgente (smart.ts lo salva). */
	keep(key: number) {
		this.q = Q.keep(this.q, key)
		this.changed()
	}

	cycleRepeat() {
		this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off'
		this.changed()
	}

	enqueue(songs: Song[], where: 'next' | 'last') {
		if (this.jamTake?.(songs)) return
		const wasEmpty = !this.current
		this.q = Q.enqueue(this.q, songs, where)
		if (this.remote) return this.sendSession(wasEmpty)
		if (wasEmpty) this.load(true)
		this.save(true)
	}

	remove(key: number) {
		this.q = Q.remove(this.q, key)
		this.changed()
	}

	move(from: number, to: number) {
		this.q = Q.move(this.q, from, to)
		this.changed()
	}

	clearUpcoming() {
		this.q = Q.clearUpcoming(this.q)
		this.changed()
	}

	/** Coda o ripetizione cambiate qui: se la musica e' altrove, a lui. */
	private changed() {
		if (this.remote) this.sendSession(false)
		else this.save(true)
	}

	/* ---------- Connect ---------- */

	/** Coda, sorgente e ripetizione, da mandare a un altro dispositivo. */
	session() {
		return { q: this.q, context: this.context, repeat: this.repeat }
	}

	private sendSession(play: boolean) {
		this.sendRemote?.('session', { session: this.session(), play })
	}

	/** Una sessione arrivata da un altro dispositivo. Le chiavi si rifanno,
	 *  come alla riapertura, perche' non si scontrino con quelle di qui. */
	private adopt(s: { q: Q.Queue; context?: Context; repeat?: Q.Repeat }) {
		const seen = new Map<number, Q.Entry>()
		const fresh = (e: Q.Entry) => seen.get(e.key) ?? seen.set(e.key, Q.renew(e)).get(e.key)!
		this.q = { ...s.q, list: s.q.list.map(fresh), source: s.q.source.map(fresh) }
		this.context = s.context
		this.repeat = s.repeat ?? 'off'
	}

	/** Qui arriva una sessione da suonare (dal dispositivo che comanda). Se il
	 *  brano e' lo stesso non si ricomincia; `play` fa partire da capo. */
	applySession(s: { q: Q.Queue; context?: Context; repeat?: Q.Repeat }, play: boolean) {
		const before = this.current?.id
		this.adopt(s)
		if (play || this.current?.id !== before) this.load(true)
		else this.save(true)
	}

	/** In copia: la coda di chi suona. */
	mirrorSession(s: { q: Q.Queue; context?: Context; repeat?: Q.Repeat }) {
		this.adopt(s)
	}

	/** In copia: brano, tempo e pausa di chi suona. */
	mirrorStatus(st: { song?: Song; playing: boolean; position: number; duration: number }) {
		if (st.song && this.current?.id !== st.song.id) {
			const i = this.q.list.findIndex((e, j) => j >= this.q.index && e.song.id === st.song!.id)
			const k = i >= 0 ? i : this.q.list.findIndex((e) => e.song.id === st.song!.id)
			if (k >= 0) this.q = { ...this.q, index: k }
			else this.q = { list: [Q.entry(st.song)], index: 0, source: [], shuffle: this.q.shuffle }
		}
		if (!this.audio.paused) this.audio.pause()
		this.audio.removeAttribute('src')
		this.playing = st.playing
		this.buffering = false
		this.duration = st.duration || this.current?.duration || 0
		this.remoteClock = { position: st.position, at: Date.now(), playing: st.playing }
		this.time = st.position
	}

	/** La musica di un altro dispositivo, da suonare qui da `at` secondi. */
	takeOver(s: { q: Q.Queue; context?: Context; repeat?: Q.Repeat }, at: number) {
		this.remote = undefined
		this.adopt(s)
		this.load(true, at)
	}

	/** "Ascolta qui": la musica passa a questo dispositivo, da dov'era. Va
	 *  chiamata da un tocco, come ogni prima riproduzione su iPhone. */
	playHere() {
		this.remote = undefined
		this.load(true, this.time)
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
		if (playing) api('scrobble', { id: song.id, submission: 'false', ...(isPrivate() && { privata: 1 }) }).catch(() => {})
	}

	/** Al server, a che punto e' e se suona (OpenSubsonic reportPlayback): cosi'
	 *  un ascolto conta per quanto e' stato davvero ascoltato, pause escluse, e
	 *  a fine brano subito (listens.ts). Prima il server sapeva solo quando un
	 *  brano partiva, e lo contava alla sua fine teorica anche se era in pausa. */
	private report(state: 'playing' | 'paused' | 'stopped') {
		const song = this.current
		if (song) api('reportPlayback', { mediaId: song.id, mediaType: 'song', positionMs: Math.round(this.audio.currentTime * 1000), state, ...(isPrivate() && { privata: 1 }) }).catch(() => {})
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
			const fresh = (e: Q.Entry) => seen.get(e.key) ?? seen.set(e.key, Q.renew(e)).get(e.key)!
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
