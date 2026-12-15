import { explicitAllowed } from './library.ts'
import express, { type Response, type Router } from 'express'
import { getUserPref, setUserPref } from './db.ts'

/* Connect di yG Music, come Spotify Connect: i dispositivi aperti dello
 * stesso utente si vedono fra loro, uno solo suona alla volta, e dagli altri
 * lo si comanda o gli si prende la musica.
 *
 * Tutto in memoria: e' lo stato di adesso, non va ricordato. Ogni app tiene
 * aperto un flusso (Server-Sent Events) su cui riceve l'elenco dei
 * dispositivi e i comandi; lo stato suo lo manda con un POST quando cambia.
 * Il dispositivo attivo e' l'ultimo che ha fatto partire l'audio (claim): gli altri,
 * vedendolo, si fermano (lo fa l'app, non il server).
 *
 * La sessione (coda, sorgente) si manda a parte e solo quando cambia: con
 * una playlist lunga pesa, e serve solo a chi prende la musica.
 *
 * Si spegne per utente dalle impostazioni dell'app (user_prefs "connect"):
 * spento, il flusso non si apre e ogni dispositivo suona per conto suo. */

type Status = { song?: Record<string, unknown>; playing: boolean; position: number; duration: number; at: number; session: number }
type Device = { id: string; name: string; kind: string; stream?: Response; status?: Status; sessionData?: unknown; seen: number; statusSent?: number; sessionSent?: number }

const users = new Map<number, Map<string, Device>>()
const active = new Map<number, string>()

const mine = (userId: number) => users.get(userId) ?? users.set(userId, new Map()).get(userId)!
const clean = (s: string | undefined, max: number) => String(s ?? '').slice(0, max)

export const connectEnabled = (userId: number) => getUserPref(userId, 'connect') !== 'off'

function send(res: Response, event: string, data: unknown) {
	res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

/** L'elenco a tutti i dispositivi aperti dell'utente. */
function broadcast(userId: number) {
	const devices = mine(userId)
	const list = [...devices.values()].map((d) => ({ id: d.id, name: d.name, kind: d.kind, online: !!d.stream, status: d.status }))
	const payload = { active: active.get(userId) ?? null, devices: list }
	for (const d of devices.values()) if (d.stream) send(d.stream, 'devices', payload)
}

export function connectRouter(): Router {
	const r = express.Router()

	// per-account settings of yG Music: only the fields sent change
	const prefs = (userId: number) => ({ connect: connectEnabled(userId), explicit: explicitAllowed(userId) })
	r.get('/impostazioni', (req, res) => res.json(prefs(req.user!.id)))
	r.put('/impostazioni', express.json(), (req, res) => {
		const body = (req.body ?? {}) as { connect?: unknown; explicit?: unknown }
		if (typeof body.connect === 'boolean') setUserPref(req.user!.id, 'connect', body.connect ? 'on' : 'off')
		if (typeof body.explicit === 'boolean') setUserPref(req.user!.id, 'esplicito', body.explicit ? 'on' : 'off')
		res.json(prefs(req.user!.id))
	})

	// il flusso di un dispositivo: finche' e' aperto, il dispositivo c'e'
	r.get('/connect', (req, res) => {
		const userId = req.user!.id
		if (!connectEnabled(userId)) return void res.status(409).json({ error: 'spento' })
		const id = clean(req.query.device as string, 64)
		if (!id) return void res.status(400).json({ error: 'device' })
		res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
		res.flushHeaders()
		const devices = mine(userId)
		const old = devices.get(id)
		old?.stream?.end()
		const device: Device = { ...old, id, name: clean(req.query.name as string, 60) || 'Dispositivo', kind: clean(req.query.kind as string, 16), stream: res, seen: Date.now() }
		devices.set(id, device)
		broadcast(userId)
		// un commento ogni 25 s: tiene aperta la connessione attraverso i proxy
		const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
		req.on('close', () => {
			clearInterval(ping)
			// una riconnessione (ricarica, pagina nuova) ha gia' preso il posto di
			// questa: la chiusura della vecchia non deve cancellare la nuova
			if (devices.get(id)?.stream !== res) return
			devices.delete(id)
			if (active.get(userId) === id) active.delete(userId)
			broadcast(userId)
		})
	})

	// lo stato di un dispositivo: brano, se suona, a che punto
	r.post('/connect/stato', express.json({ limit: '2mb' }), (req, res) => {
		const userId = req.user!.id
		const device = mine(userId).get(clean(req.body?.device, 64))
		if (!device) return void res.status(404).json({ error: 'device' })
		// le richieste arrivano fuori ordine: quella con la coda di una playlist
		// lunga ci mette secondi a salire, e un "sto suonando" partito prima
		// della pausa arrivava dopo. Gli altri dispositivi facevano ripartire la
		// timeline da soli. Vale l'ora in cui il dispositivo l'ha mandata.
		const sent = Number(req.body.sent) || Date.now()
		if (req.body.session !== undefined && sent >= (device.sessionSent ?? 0)) {
			device.sessionData = req.body.session
			device.sessionSent = sent
		}
		if (sent < (device.statusSent ?? 0)) return void res.json({ ok: true, old: true })
		device.statusSent = sent
		const s = req.body.status ?? {}
		device.status = { song: s.song, playing: !!s.playing, position: Number(s.position) || 0, duration: Number(s.duration) || 0, at: Date.now(), session: Number(s.session) || 0 }
		// attivo e' chi ha appena fatto partire l'audio e lo dice (claim), non
		// chi manda il solito aggiornamento: un vecchio "sto suonando", da un
		// dispositivo che non si era ancora fermato, si riprendeva la musica
		if (device.status.playing && req.body.claim) active.set(userId, device.id)
		else if (active.get(userId) === device.id && !device.status.song) active.delete(userId)
		broadcast(userId)
		res.json({ ok: true })
	})

	// la coda e la sorgente di un dispositivo, per prendergli la musica
	r.get('/connect/sessione', (req, res) => {
		const device = mine(req.user!.id).get(clean(req.query.device as string, 64))
		if (!device) return void res.status(404).json({ error: 'device' })
		res.json({ session: device.sessionData ?? null, status: device.status ?? null })
	})

	// un comando a un altro dispositivo dello stesso utente
	r.post('/connect/comando', express.json({ limit: '2mb' }), (req, res) => {
		const target = mine(req.user!.id).get(clean(req.body?.target, 64))
		if (!target?.stream) return void res.status(404).json({ error: 'device' })
		send(target.stream, 'command', { command: clean(req.body.command, 32), value: req.body.value ?? null, from: clean(req.body.from, 64) })
		res.json({ ok: true })
	})

	return r
}

/** The user is gone or may not listen any more: their open devices are let go. */
export function disconnect(userId: number) {
	const devices = [...(users.get(userId)?.values() ?? [])]
	users.get(userId)?.clear() // first: a closing stream finds itself already out
	users.delete(userId)
	active.delete(userId)
	for (const d of devices) d.stream?.end()
}

/** Per i test. */
export function _reset() {
	users.clear()
	active.clear()
}
