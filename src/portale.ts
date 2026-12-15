import { Router, type NextFunction, type Request, type Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { randomBytes } from 'node:crypto'
import {
	createAppPassword,
	createUser,
	deleteAppPassword,
	deleteAppPasswordsOf,
	deleteUser,
	deleteWebSessionsOf,
	exportUser,
	usersWithEmail,
	getUser,
	getUserByEmail,
	listAppPasswords,
	setUserEmail,
	setUsername,
	type User
} from './db.ts'
import * as connect from './connect.ts'
import * as jam from './jam.ts'
import * as listens from './listens.ts'
import { dropCodes } from './sso.ts'
import { importsOf, MAX_TRACKS, startImport } from './imports.ts'

/* API interna per il portale yG (yrb4g.com): l'utente gestisce le proprie
 * credenziali per-dispositivo da li', non da qui.
 *
 * PERCHE' NON L'API DI /admin CHE C'E' GIA'. Quella custodisce gli ARL di
 * Deezer e le password di tutti: darla al portale vorrebbe dire che una falla
 * nel portale e' una falla qui dentro. Questo router fa tre cose — elenca,
 * crea, revoca, per UNA email alla volta — e nient'altro.
 *
 * DI CHI SI FIDA E PERCHE'. Il portale ha gia' autenticato l'utente con OIDC
 * e ci dice quale email sta chiedendo: e' lui la parte autenticata, con un
 * token dedicato. Ruscello non puo' verificare l'identita' per conto suo —
 * non parla OIDC e non ha un browser da mandare all'IdP. Senza il token in
 * ambiente il router non viene montato affatto: chiuso per default.
 *
 * E' raggiungibile solo dalla porta di amministrazione (4534), che sta su un
 * indirizzo privato. L'API Subsonic pubblica non lo espone.
 */

function tokenValido(atteso: string, header: string | undefined): boolean {
	const [schema, dato] = (header ?? '').split(' ')
	if (schema !== 'Bearer' || !dato) return false
	const a = Buffer.from(dato)
	const b = Buffer.from(atteso)
	// timingSafeEqual pretende la stessa lunghezza, e la lunghezza di un
	// token non e' un segreto: si confronta solo quando combacia.
	return a.length === b.length && timingSafeEqual(a, b)
}

/* L'utente musica dietro un'identita' SSO.
 *
 * CHI HA L'ACCESSO SU AUTHENTIK HA UN ACCOUNT MUSICA, punto: l'autorizzazione
 * la decide il gruppo `svc-musica`, e il portale la verifica prima di
 * chiamare. Fare aspettare qualcuno che e' gia' stato autorizzato, perche'
 * manca una riga in una tabella, sarebbe burocrazia nostra.
 *
 * Tre casi, in quest'ordine:
 *   1. c'e' un utente con questa email -> e' lui, senza domande; with `fresh` the account
 *      takes the name they have on authentik (owner 15/12/2026);
 *   2. c'e' un utente con lo STESSO USERNAME dell'SSO e nessuna email -> e'
 *      la stessa persona prima che esistesse l'SSO (gli 8 account nati da
 *      Navidrome si chiamano come su authentik), e collegarlo gli restituisce
 *      playlist, preferiti e ascolti invece di dargli una libreria vuota
 *      accanto alla sua;
 *   3. nessuno dei due -> account nuovo.
 *
 * Il caso 2 e' anche il solo punto in cui si puo' sbagliare persona, ed e' il
 * motivo per cui gli account che esistevano prima vanno mappati a mano una
 * volta sola: dopo, resta solo il caso 1.
 *
 * La password del conto di un utente creato qui e' casuale e non la vede
 * nessuno: serve solo al Basic di /admin, dove questi utenti non entrano. I
 * client usano le app password.
 */
function utente(req: Request): User {
	const dati = (req.body ?? {}) as Record<string, unknown>
	return userForIdentity(String(req.query.email ?? dati.email ?? ''), String(req.query.username ?? dati.username ?? ''))
}

/** La stessa regola vale per il login del player nel browser (sso.ts), dove
 *  email e username li firma authentik invece del portale. `fresh`: the name comes from a login
 *  just made. The portal's can be 8 hours old, and would put back the one before a rename. */
export function userForIdentity(emailRaw: string, usernameRaw: string, fresh = false): User {
	const email = emailRaw.trim().toLowerCase()
	const username = usernameRaw.trim()
	if (!email) throw new Error('email mancante')

	const perEmail = getUserByEmail(email)
	if (perEmail) {
		// the built-in admin keeps its name (owner 15/12/2026), on authentik it is akadmin
		if (!fresh || !username || username === perEmail.username || perEmail.username === 'admin') return perEmail
		const taken = getUser(username)
		if (taken && taken.id !== perEmail.id) {
			console.error(`[utenti] ${JSON.stringify(perEmail.username)} is ${JSON.stringify(username)} on authentik, but another user has that name`)
			return perEmail
		}
		setUsername(perEmail.id, username)
		return { ...perEmail, username }
	}
	if (!username) throw new Error('nessun utente musica per questa email')

	const perUsername = getUser(username)
	if (perUsername) {
		if (perUsername.email) throw new Error('username gia\' collegato a un\'altra identita\'')
		setUserEmail(perUsername.id, email)
		return { ...perUsername, email }
	}
	const nuovo = createUser(username, randomBytes(24).toString('base64url'), false)
	setUserEmail(nuovo.id, email)
	return { ...nuovo, email }
}

export function portaleRouter(token = process.env.YG_PORTAL_TOKEN): Router | undefined {
	if (!token || token.length < 32) return undefined
	const router = Router()

	router.use((req: Request, res: Response, next: NextFunction) => {
		if (!tokenValido(token, req.headers.authorization)) {
			res.status(401).json({ error: 'token non valido' })
			return
		}
		next()
	})

	const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
		try {
			fn(req, res)
		} catch (err) {
			res.status(404).json({ error: (err as Error).message })
		}
	}

	router.get(
		'/app-passwords',
		wrap((req, res) => {
			const u = utente(req)
			res.json({
				username: u.username,
				// Mai la password: esiste in chiaro solo nella risposta alla
				// creazione, e il portale la mostra una volta sola.
				app_passwords: listAppPasswords(u.id).map((c) => ({
					id: c.id,
					label: c.label,
					created_at: c.created_at,
					last_used_at: c.last_used_at
				}))
			})
		})
	)

	router.post(
		'/app-passwords',
		wrap((req, res) => {
			const u = utente(req)
			const label =
				String((req.body as Record<string, unknown>)?.label ?? '')
					.trim()
					.slice(0, 40) || 'Dispositivo'
			res.status(201).json({ ...createAppPassword(u.id, label), label })
		})
	)

	router.delete(
		'/app-passwords/:id',
		wrap((req, res) => {
			const u = utente(req)
			// L'id da solo non basta: senza il controllo sul proprietario, un
			// bug nel portale revocherebbe le credenziali di qualcun altro.
			const tolta = deleteAppPassword(Number(req.params.id), u.id)
			// a lost phone stops following the others; they open their stream again by themselves
			if (tolta) connect.disconnect(u.id)
			res.status(tolta ? 200 : 404).json({ ok: tolta })
		})
	)

	/* Playlist da altre piattaforme (imports.ts). Il portale ha gia' letto la
	 * sorgente: qui arrivano un nome e i brani (titolo, artista, ISRC), oppure
	 * l'id di una playlist Deezer. Si risponde subito con l'id; lo stato si
	 * chiede con GET. */
	router.post(
		'/imports',
		wrap((req, res) => {
			const u = utente(req)
			const body = (req.body ?? {}) as { name?: unknown; deezerPlaylist?: unknown; tracks?: unknown }
			const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
			const tracks = (Array.isArray(body.tracks) ? body.tracks : [])
				.slice(0, MAX_TRACKS)
				.map((t: Record<string, unknown>) => ({ title: str(t?.title, 300), artist: str(t?.artist, 300), isrc: str(t?.isrc, 12) || undefined }))
				.filter((t) => t.title && t.artist)
			const deezerPlaylist = /^\d{1,15}$/.test(String(body.deezerPlaylist ?? '')) ? String(body.deezerPlaylist) : undefined
			if (!deezerPlaylist && !tracks.length) throw new Error('nessun brano da importare')
			const job = startImport(u, str(body.name, 100), { deezerPlaylist, tracks })
			res.status(202).json({ id: job.id })
		})
	)

	router.get(
		'/imports',
		wrap((req, res) => {
			const u = utente(req)
			res.json({ imports: importsOf(u.id).map(({ userId: _, ...i }) => i) })
		})
	)

	/* Chi non e' piu' autorizzato non deve piu' entrare.
	 *
	 * Togliere qualcuno da `svc-musica` su authentik gli toglie la tile nel
	 * portale, ma le credenziali gia' emesse continuerebbero a funzionare per
	 * sempre: i client Subsonic non hanno una sessione da invalidare, e
	 * Ruscello non parla OIDC, quindi non puo' accorgersene da solo. Qualcuno
	 * gli deve dire chi c'e' ancora, ed e' questa chiamata.
	 *
	 * Revoca solo le credenziali, non l'utente: playlist, preferiti e ascolti
	 * restano dove sono, perche' un accesso tolto per sbaglio si rida' senza
	 * aver perso niente. E tocca solo gli utenti collegati a un'identita':
	 * i conti nati prima del portale non li conosce authentik, e cancellargli
	 * le credenziali vorrebbe dire spegnere la musica a chi non c'entra. */
	router.post(
		'/sincronizza',
		wrap((req, res) => {
			const autorizzate = new Set(
				(((req.body as { emails?: unknown }).emails ?? []) as string[]).map((e) =>
					String(e).trim().toLowerCase()
				)
			)
			// Una lista vuota e' quasi sempre una query andata storta, non "non
			// e' piu' autorizzato nessuno": rifiutare costa un messaggio,
			// eseguire costa la musica a tutti.
			if (autorizzate.size === 0) throw new Error('lista vuota: non revoco niente')

			const revocati: { username: string; credenziali: number }[] = []
			for (const u of usersWithEmail()) {
				if (autorizzate.has(String(u.email).toLowerCase())) continue
				// e le sessioni del player nel browser, che altrimenti durerebbero
				// fino alla scadenza
				const quante = deleteAppPasswordsOf(u.id) + deleteWebSessionsOf(u.id)
				dropCodes(u.id)
				// what is already open does not ask for credentials again
				jam.disconnect(u.id)
				connect.disconnect(u.id)
				if (quante > 0) revocati.push({ username: u.username, credenziali: quante })
			}
			res.json({ autorizzati: autorizzate.size, revocati })
		})
	)

	/* The person's own rights over their data (GDPR art. 15, 17, 20): the copy they download and the
	 * deletion they asked for, 14 days before, on yrb4g.com (yG repo: lib/deletions.js and
	 * deploy/bin/accounts.py, which calls this). Never `utente()` here: it creates who is missing. */
	const known = (req: Request, res: Response): User | undefined => {
		const u = getUserByEmail(String(req.query.email ?? '').trim().toLowerCase())
		if (!u) res.status(404).json({ error: 'unknown user' })
		return u
	}

	router.get(
		'/user',
		wrap((req, res) => {
			const u = known(req, res)
			if (u) res.json(exportUser(u))
		})
	)

	router.delete(
		'/user',
		wrap((req, res) => {
			const u = known(req, res)
			if (!u) return
			if (u.is_admin) {
				res.status(403).json({ error: 'administrator' })
				return
			}
			deleteUser(u.id)
			dropCodes(u.id)
			jam.disconnect(u.id)
			connect.disconnect(u.id)
			listens.forget(u.id)
			res.json({ ok: true })
		})
	)

	return router
}
