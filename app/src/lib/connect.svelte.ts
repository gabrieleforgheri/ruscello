import { untrack } from 'svelte'
import { player } from './player.svelte.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import type { Song } from './subsonic.ts'

/* Connect, come Spotify Connect (server: src/connect.ts). Ogni app aperta e'
 * un dispositivo dell'utente: vede gli altri, vede chi suona, lo comanda
 * (play, pausa, avanti, salto, coda) e gli prende la musica. Suona uno solo
 * alla volta: quando un altro parte, questo si ferma e diventa una copia di
 * lui (player.remote), e i comandi di qui vanno a lui.
 *
 * Il nome del dispositivo si indovina dal browser e si cambia nelle
 * impostazioni. Connect si spegne per l'utente dalle impostazioni: allora
 * ogni dispositivo suona per conto suo. */

export type Device = {
	id: string
	name: string
	kind: string
	online: boolean
	status?: { song?: Song; playing: boolean; position: number; duration: number; at: number; session: number; volume?: number }
}

const ID = 'yg-music:dispositivo'
const NAME = 'yg-music:nome-dispositivo'
const read = (k: string) => {
	try {
		return localStorage.getItem(k)
	} catch {
		return null
	}
}
const write = (k: string, v: string) => {
	try {
		localStorage.setItem(k, v)
	} catch {}
}

function guess(): { name: string; kind: string } {
	const ua = navigator.userAgent
	const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
	if (/iPhone/.test(ua)) return { name: 'iPhone', kind: 'phone' }
	if (/iPad/.test(ua) || touchMac) return { name: 'iPad', kind: 'tablet' }
	if (/Android/.test(ua)) return /Mobile/.test(ua) ? { name: 'Android', kind: 'phone' } : { name: t('Tablet Android'), kind: 'tablet' }
	const os = /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'PC Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : t('Computer')
	const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ''
	return { name: browser ? `${os} · ${browser}` : os, kind: 'computer' }
}

/* L'identita' vale per scheda (sessionStorage), il nome per il browser
 * (localStorage): due schede aperte sullo stesso computer con la stessa
 * identita' si rubavano il flusso a vicenda, e il server le vedeva sparire e
 * tornare ogni tre secondi. */
let tabId: string | null = null
try {
	tabId = sessionStorage.getItem(ID)
	if (!tabId) sessionStorage.setItem(ID, (tabId = crypto.randomUUID()))
} catch {}
const guessed = guess()
export const thisDevice = $state({
	id: tabId ?? crypto.randomUUID(),
	name: read(NAME) || guessed.name,
	kind: guessed.kind
})

export const connect = $state({
	/** Connect acceso per questo utente (le impostazioni, sul server) */
	enabled: false,
	/** gli altri dispositivi aperti */
	devices: [] as Device[],
	active: null as string | null
})

let stream: EventSource | undefined
let claiming = false
let lastEvents = 0
let session = 0
let mirrored = { device: '', session: -1 }

async function post(path: string, body: unknown) {
	const res = await fetch(`/app/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
	if (!res.ok) throw new Error(String(res.status))
}

export function command(target: string, name: string, value?: unknown) {
	return post('/connect/comando', { target, command: name, value, from: thisDevice.id }).catch(() => toast(t('Il dispositivo non risponde')))
}
player.sendRemote = (name, value) => player.remote && command(player.remote.id, name, value)

/* ---------- il flusso ---------- */

export function startConnect() {
	if (!connect.enabled || stream) return
	const q = new URLSearchParams({ device: thisDevice.id, name: thisDevice.name, kind: thisDevice.kind })
	stream = new EventSource(`/app/api/connect?${q}`)
	stream.addEventListener('devices', (e) => onDevices(JSON.parse((e as MessageEvent).data)))
	stream.addEventListener('command', (e) => onCommand(JSON.parse((e as MessageEvent).data)))
	// alla (ri)connessione il server non sa cosa suona qui: glielo si dice
	stream.addEventListener('open', () => report(true))
	// EventSource riprova da solo se la connessione cade, ma non dopo una
	// risposta d'errore (un 502 mentre Ruscello si riavvia): allora si riapre
	// qui, fra poco, finche' Connect e' acceso
	const mine = stream
	mine.addEventListener('error', () => {
		if (mine.readyState !== EventSource.CLOSED || stream !== mine) return
		stream = undefined
		setTimeout(startConnect, 5000)
	})
}

export function stopConnect() {
	stream?.close()
	stream = undefined
	connect.devices = []
	connect.active = null
	player.remote = undefined
}

export async function setConnectEnabled(on: boolean) {
	const res = await fetch('/app/api/impostazioni', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ connect: on }) })
	if (!res.ok) throw new Error(String(res.status))
	connect.enabled = on
	if (on) startConnect()
	else stopConnect()
}

export function renameDevice(name: string) {
	thisDevice.name = name.trim().slice(0, 60) || guessed.name
	write(NAME, thisDevice.name)
	if (stream) {
		stopConnect()
		startConnect()
	}
}

let recheck: ReturnType<typeof setTimeout>
function onDevices(p: { active: string | null; devices: Device[] }) {
	connect.devices = p.devices.filter((d) => d.id !== thisDevice.id)
	connect.active = p.active
	// qui la musica e' appena partita: l'elenco puo' essere di prima che il
	// server lo sapesse. Lo si riguarda fra poco (se nel frattempo ne arriva
	// uno nuovo, vale quello)
	const wait = 2500 - (Date.now() - player.startedAt)
	clearTimeout(recheck)
	if (claiming || wait > 0) return void (recheck = setTimeout(() => onDevices(p), Math.max(wait, 400)))
	const other = p.active && p.active !== thisDevice.id ? connect.devices.find((d) => d.id === p.active) : undefined
	if (other?.status?.song) return void mirror(other)
	// chi suonava se n'e' andato o si e' fermato del tutto: qui resta la sua coda, in pausa
	if (player.remote) {
		player.remote = undefined
		player.playing = false
	}
}

/** Un altro suona: qui ci si ferma e si fa da telecomando. */
async function mirror(d: Device) {
	const st = d.status!
	// da qui in poi non si suona: il server deve saperlo, o quando si
	// riprende la musica non vedrebbe un "ho appena cominciato"
	if (!player.remote && stream) post('/connect/stato', { device: thisDevice.id, status: { song: pick(player.current), playing: false, position: player.time, duration: player.duration, session, volume: player.volume }, sent: Date.now() }).catch(() => {})
	player.remote = { id: d.id, name: d.name, kind: d.kind }
	if (mirrored.device !== d.id || mirrored.session !== st.session) {
		mirrored = { device: d.id, session: st.session }
		const res = await fetch(`/app/api/connect/sessione?device=${encodeURIComponent(d.id)}`, { credentials: 'same-origin' }).catch(() => undefined)
		const body = res?.ok ? await res.json() : undefined
		if (body?.session?.q) player.mirrorSession(body.session)
	}
	// durante l'attesa della coda puo' essere arrivata una pausa: vale l'ultimo stato, non quello di prima
	const now = connect.devices.find((x) => x.id === d.id)?.status ?? st
	if (player.remote?.id === d.id) player.mirrorStatus(now)
}

/* ---------- i comandi da un altro dispositivo ---------- */

async function onCommand(c: { command: string; value: unknown; from: string }) {
	switch (c.command) {
		case 'play':
			return player.play()
		case 'pause':
			return player.audio.pause()
		case 'next':
			return player.next()
		case 'previous':
			return player.previous()
		case 'seek':
			return player.seek(Number(c.value) || 0)
		case 'volume':
			return player.setVolume(Number(c.value))
		case 'session': {
			const v = c.value as { session: Parameters<typeof player.applySession>[0]; play: boolean }
			return player.applySession(v.session, v.play)
		}
		case 'take': {
			// "suona qui", scelto da un altro dispositivo: si prende la musica di chi suona
			const from = String((c.value as { from?: string } | null)?.from ?? c.from)
			const res = await fetch(`/app/api/connect/sessione?device=${encodeURIComponent(from)}`, { credentials: 'same-origin' }).catch(() => undefined)
			const body = res?.ok ? await res.json() : undefined
			if (!body?.session?.q) return
			const st = body.status as Device['status']
			const at = st ? st.position + (st.playing ? (Date.now() - st.at) / 1000 : 0) : 0
			player.takeOver(body.session, at)
			// iPhone non lascia partire l'audio senza un tocco su questo dispositivo
			setTimeout(() => player.audio.paused && toast(t('Tocca play per ascoltare qui')), 1500)
			return
		}
	}
}

/** "Suona su quel dispositivo", dall'elenco. */
export function transferTo(target: string) {
	const from = player.remote?.id ?? thisDevice.id
	return command(target, 'take', { from })
}

/* ---------- lo stato di qui, agli altri ---------- */

const pick = (s: Song | undefined) =>
	s && { id: s.id, title: s.title, artist: s.artist, artistId: s.artistId, album: s.album, albumId: s.albumId, coverArt: s.coverArt, duration: s.duration }

// untrack: chiamata dagli effetti qui sotto, non deve farli dipendere dal tempo che scorre
const report = (withSession = false) =>
	untrack(async () => {
		if (!stream || player.remote) return
		const status = { song: pick(player.current), playing: player.playing, position: player.audio.currentTime || player.time, duration: player.duration, session, volume: player.volume }
		// l'audio e' appena partito qui: la musica e' nostra (claim)
		const claim = player.playing && player.audioEvents !== lastEvents
		lastEvents = player.audioEvents
		claiming = claim
		// sent: il server scarta cio' che arriva dopo una notizia piu' nuova
		await post('/connect/stato', { device: thisDevice.id, status, claim, sent: Date.now(), ...(withSession && { session: player.session() }) }).catch(() => {})
		claiming = false
	})

$effect.root(() => {
	// coda, sorgente o ripetizione cambiate: la sessione nuova, insieme allo stato
	$effect(() => {
		void [player.q, player.context, player.repeat]
		if (player.remote) return
		session++
		report(true)
	})
	// play, pausa, brano, salto
	$effect(() => {
		void [player.playing, player.current?.id, player.seeks, player.audioEvents]
		report()
	})
})
// mentre suona, ogni tanto: chi guarda da un altro dispositivo non va alla deriva
setInterval(() => player.playing && !player.remote && report(), 15_000)
