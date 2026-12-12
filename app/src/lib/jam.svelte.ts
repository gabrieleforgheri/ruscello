import { player } from './player.svelte.ts'
import { layout, togglePanel } from './layout.svelte.ts'
import { screens, open as openScreen } from './screens.svelte.ts'
import * as Q from './queue.ts'
import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'
import type { Song } from './subsonic.ts'

/* Jam, like Spotify's (owner 12/12/2026; server: src/jam.ts). The host's player plays and owns
 * the queue: this publishes it, and runs the songs and commands others send. Who joins "in
 * person" is a remote of the host (the player's Connect mirror); who joins "remotely" plays the
 * same song here in sync, and their pause is only theirs, like Spotify. */

export type Mode = 'host' | 'remote' | 'person'
export type Person = { id: string; name: string; avatar: string | null; mode: Mode; guest: boolean }
export type JamEntry = { song: Song & { cover?: string }; by?: string; key?: number }
export type JamView = {
	id: string
	host: { name: string; avatar: string | null }
	allow: boolean
	ends: number
	people: Person[]
	current?: JamEntry
	position: number
	playing: boolean
	at: number
	queue: JamEntry[]
}

export const jam = $state<{ id?: string; me?: string; mode?: Mode; view?: JamView }>({})
/** Who added a song, by the id the Jam gives them */
export const person = (id?: string) => jam.view?.people.find((p) => p.id === id)

const KEY = 'yg-music:jam'
const base = (id: string) => `/app/api/jam/${encodeURIComponent(id)}`
const post = (path: string, body?: unknown, method = 'POST') =>
	fetch(path, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

let events: EventSource | undefined

export async function startJam(): Promise<boolean> {
	const r = await post('/app/api/jam').catch(() => undefined)
	if (!r?.ok) return (toast(t('Non è stato possibile avviare la Jam')), false)
	const { id } = (await r.json()) as { id: string }
	open(id)
	return true
}

export const jamInfo = (id: string) =>
	fetch(base(id), { credentials: 'same-origin' }).then(async (r) => (r.ok ? ((await r.json()) as { host: { name: string; avatar: string | null }; mode: Mode | null }) : undefined))

export async function joinJam(id: string, mode: 'remote' | 'person'): Promise<boolean> {
	const r = await post(`${base(id)}/entra`, { mode }).catch(() => undefined)
	if (!r?.ok) return (toast(r?.status === 409 ? t('La Jam è al completo') : t('Questa Jam è finita')), false)
	open(id)
	return true
}

/** Leaving: the host's leaving ends it for everyone, like Spotify. */
export async function leaveJam() {
	if (jam.id) await post(`${base(jam.id)}/esci`).catch(() => {})
	close(jam.mode === 'host' ? t('Jam terminata') : t('Sei uscito dalla Jam'))
}

export const jamCommand = (name: string, value?: number) => {
	if (!jam.id) return
	if (jam.mode !== 'host' && !jam.view?.allow) return toast(t('Chi ospita ha permesso solo di aggiungere brani'))
	void post(`${base(jam.id)}/comando`, { name, value }).then((r) => r.status === 403 && toast(t('Chi ospita ha permesso solo di aggiungere brani')))
}
export const setAllow = (allow: boolean) => jam.id && post(`${base(jam.id)}/impostazioni`, { allow }, 'PUT')
export const removePerson = (pid: string) => jam.id && post(`${base(jam.id)}/persone/${encodeURIComponent(pid)}`, undefined, 'DELETE')
/** The Jam's own view, like Spotify's: the queue with the Jam on top (the panel on the computer). */
export function showJam() {
	if (layout.desktop) layout.panel !== 'queue' && togglePanel('queue')
	else if (!screens.queue) openScreen('queue')
}
export const inviteLink = () => (jam.id ? `${location.origin}/app/jam/${jam.id}` : '')

/** Songs a participant adds: to the host's queue, through the server. */
function addToJam(songs: Song[]): boolean {
	if (!jam.id || jam.mode === 'host') return false
	void post(`${base(jam.id)}/aggiungi`, { ids: songs.map((s) => s.id) }).then((r) => toast(r.ok ? t('Aggiunto alla Jam') : t('Non è stato possibile aggiungere il brano')))
	return true
}

function open(id: string) {
	events?.close()
	jam.id = id
	try {
		sessionStorage.setItem(KEY, id)
	} catch {}
	events = new EventSource(`${base(id)}/eventi`)
	events.addEventListener('hello', (e) => {
		const h = JSON.parse((e as MessageEvent).data) as { me: string; mode: Mode }
		jam.me = h.me
		jam.mode = h.mode
		hook()
	})
	events.addEventListener('state', (e) => {
		jam.view = JSON.parse((e as MessageEvent).data) as JamView
		follow()
	})
	events.addEventListener('add', (e) => {
		const a = JSON.parse((e as MessageEvent).data) as { songs: Song[]; by: string }
		const who = person(a.by)
		player.enqueue(a.songs.map((s) => ({ ...s, jamBy: who && { id: who.id, name: who.name, avatar: who.avatar } })), 'last')
		if (who) toast(t('{0} ha aggiunto {1}', who.name, a.songs[0]?.title ?? ''))
	})
	events.addEventListener('cmd', (e) => run(JSON.parse((e as MessageEvent).data) as { name: string; value?: number }))
	events.addEventListener('end', (e) => {
		const removed = (JSON.parse((e as MessageEvent).data) as { removed?: boolean }).removed
		close(removed ? t('Sei stato rimosso dalla Jam') : t('La Jam è finita'))
	})
	// a 404 on reconnect: the Jam is over
	events.onerror = () => {
		if (events?.readyState === EventSource.CLOSED) close(t('La Jam è finita'))
	}
}

function close(message?: string) {
	events?.close()
	events = undefined
	const wasPerson = jam.mode === 'person'
	jam.id = jam.me = jam.mode = jam.view = undefined
	try {
		sessionStorage.removeItem(KEY)
	} catch {}
	player.jamTake = player.jamControl = undefined
	if (wasPerson && player.remote?.id === 'jam') {
		player.remote = undefined
		player.sendRemote = undefined
	}
	if (message) toast(message)
}

/* ---------- the host ---------- */

function run(c: { name: string; value?: number }) {
	if (jam.mode !== 'host') return
	if (c.name === 'play') player.play()
	else if (c.name === 'pause') player.playing && player.toggle()
	else if (c.name === 'next') player.next()
	else if (c.name === 'previous') player.previous()
	else if (c.name === 'seek' && c.value !== undefined) player.seek(c.value)
	else if (c.name === 'jump' && c.value !== undefined) player.jump(c.value)
}

type Jammed = Song & { jamBy?: { id: string } }
let lastSent = ''
function publish() {
	if (jam.mode !== 'host' || !jam.id) return
	const cur = Q.current(player.q)
	const body = {
		current: cur && { song: cur.song, by: (cur.song as Jammed).jamBy?.id, key: cur.key },
		position: player.time,
		playing: player.playing,
		queue: player.upcoming.slice(0, 60).map((e) => ({ song: e.song, by: (e.song as Jammed).jamBy?.id, key: e.key }))
	}
	const sig = JSON.stringify([body.current?.key, body.playing, body.queue.map((e) => e.key), Math.round(player.time / 5)])
	if (sig === lastSent) return
	lastSent = sig
	void post(`${base(jam.id)}/stato`, body).catch(() => {})
}

$effect.root(() => {
	$effect(() => {
		// what the others see changes with the song, the pause, the queue and big jumps in time
		void [player.current, player.playing, player.upcoming, player.seeks]
		if (jam.mode === 'host') queueMicrotask(publish)
	})
})
setInterval(() => jam.mode === 'host' && publish(), 5000)

/* ---------- who joins ---------- */

/** Where the Jam is now, in seconds of its song. */
const jamTime = (v: JamView) => v.position + (v.playing ? (Date.now() - v.at) / 1000 : 0)
let syncing = false
/** remote: paused here by the listener, not by the Jam (Spotify: "paused just for them") */
let pausedHere = false

function hook() {
	if (jam.mode === 'host') return
	player.jamTake = addToJam
	// the transport buttons change the Jam for everyone, when the host allows it
	player.jamControl = (name: string, value?: number) => {
		if (syncing) return false
		if (jam.mode === 'remote' && (name === 'play' || name === 'pause')) return remoteToggle()
		jamCommand(name, value)
		return true
	}
	if (jam.mode === 'person') {
		player.remote = { id: 'jam', name: t('Jam di {0}', jam.view?.host.name ?? ''), kind: 'jam' }
		player.sendRemote = (command: string, value?: unknown) => {
			if (command === 'session') return toast(t('In una Jam aggiungi i brani alla coda'))
			if (command === 'volume') return
			jamCommand(command, typeof value === 'number' ? value : undefined)
		}
	}
	follow()
}

function follow() {
	const v = jam.view
	if (!v || jam.mode === 'host' || !jam.mode) return
	const list = [v.current, ...v.queue].filter((e): e is JamEntry => !!e).map((e) => ({ ...e.song, jamBy: person(e.by) }))
	if (jam.mode === 'person') {
		if (player.remote?.id === 'jam') player.remote = { id: 'jam', name: t('Jam di {0}', v.host.name), kind: 'jam' }
		player.mirrorSession({ q: list.length ? Q.start(list, 0, false) : Q.empty() })
		player.mirrorStatus({ song: list[0], playing: v.playing, position: jamTime(v), duration: list[0]?.duration ?? 0 })
		return
	}
	// remote: the same song here, at the same point
	const song = list[0]
	if (!song) return
	syncing = true
	try {
		if (player.current?.id !== song.id) {
			pausedHere = false
			player.takeOver({ q: Q.start(list, 0, false) }, jamTime(v))
		} else {
			player.mirrorSession({ q: { ...Q.start(list, 0, false), index: 0 } })
			if (!v.playing && player.playing) player.toggle()
			else if (v.playing && !player.playing && !pausedHere) player.play()
			else if (v.playing && player.playing && Math.abs(player.time - jamTime(v)) > 3) player.seek(jamTime(v))
		}
	} finally {
		syncing = false
	}
}

/** For a remote listener: their own pause stays; their play goes back to where the Jam is. */
export function remoteToggle(): boolean {
	if (jam.mode !== 'remote' || !jam.view) return false
	syncing = true
	if (player.playing) {
		pausedHere = true
		player.toggle()
		syncing = false
	} else {
		pausedHere = false
		player.seek(jamTime(jam.view))
		player.play()
		syncing = false
	}
	return true
}

/** After a reload: back into the Jam this tab was in. */
export async function resumeJam() {
	let id: string | null = null
	try {
		id = sessionStorage.getItem(KEY)
	} catch {}
	if (!id) return
	const info = await jamInfo(id).catch(() => undefined)
	if (info?.mode) open(id)
	else close()
}
