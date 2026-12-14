import express, { type Router } from 'express'
import { history } from './listens.ts'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageSession } from './sso.ts'
import { authenticate } from './subsonic/auth.ts'
import { isImage, MAX_COVER, saveCover } from './covers.ts'
import * as playlists from './playlists.ts'
import { writable } from './playlists.ts'
import * as stats from './stats.ts'
import { home } from './home.ts'
import { param } from './db.ts'
import * as mixes from './mixes.ts'
import * as wrapped from './wrapped.ts'
import * as blends from './blends.ts'
import * as jam from './jam.ts'
import { daylist, daylistCard } from './daylist.ts'
import * as catalog from './catalog.ts'
import * as library from './library.ts'
import * as E from './subsonic/entities.ts'
import { connectEnabled, connectRouter } from './connect.ts'
import { artistStats, canvas, credits } from './spotify.ts'

/* yG Music: il player di music.yrb4g.com, nel browser e installato sul
 * telefono (cartella app/, Svelte). Rifa' Navify (github.com/fredric27/navify)
 * nel browser, perche' su iPhone non si installano app fuori dall'App Store.
 * Dal 24/09/2026 sostituisce Feishin anche sul computer: / porta qui (web.ts).
 * Project notes and decisions: .claude/kb/yg-music.md and .claude/kb/decisions.md.
 *
 * Stessa origine dell'API: il cookie della sessione (sso.ts) vale anche per
 * le chiamate /rest dell'app, e il login e' quello di yrb4g.com. */

/** Il JSON delle richieste, per tutto il server tranne Connect: Connect ha il
 *  suo limite, dopo il login (connect.ts). La coda di una playlist lunga
 *  supera i 100 kB e qui veniva rifiutata prima di arrivarci: il server
 *  teneva la coda vecchia, e "suona sul Mac" faceva ripartire quella (un
 *  brano in pausa da un quarto d'ora) invece di quella del telefono. */
export function jsonBody(limit: string): express.RequestHandler {
	const json = express.json({ limit })
	return (req, res, next) => (req.path.startsWith('/app/api/connect/') ? next() : json(req, res, next))
}

// Smart Shuffle e mix (mixes.ts). I brani come quelli di Subsonic, per il player.
const songs = async (userId: number, tracks: catalog.CTrack[]) => {
	const ctx = E.makeCtx(userId)
	return (await catalog.withArtists(tracks)).map((t) => E.song(t, ctx))
}

export function appRouter(dir: string): Router | undefined {
	if (!existsSync(join(dir, 'index.html'))) return undefined
	const router = express.Router()
	const indexHtml = readFileSync(join(dir, 'index.html'), 'utf8')

	// I file di Vite hanno l'impronta nel nome: si tengono un anno.
	router.use('/assets', express.static(join(dir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
	// Jam guests without an account (jam.ts): their own few routes, no session
	router.use('/jam-ospiti', jam.guestRouter(songs))
	router.use('/api', apiRouter())
	const guestHtml = existsSync(join(dir, 'ospite.html')) ? readFileSync(join(dir, 'ospite.html'), 'utf8') : undefined
	// Il resto dei file (manifest, font) e' pubblico come il codice: il
	// browser scarica il manifest senza cookie. Dietro al login ci sono i dati.
	router.use(express.static(dir, { index: false }))

	// Ogni altro percorso e' una pagina dell'app (il router e' nel client).
	router.get('/{*pagina}', (req, res) => {
		// senza sessione si passa dal login di yrb4g.com e si torna qui
		// a Jam link opened without an account: the guest page, in person only
		if (!pageSession(req) && guestHtml && /^\/jam\/[\w-]{16}$/.test(req.path)) {
			res.type('html').set('Cache-Control', 'no-cache').send(guestHtml)
			return
		}
		if (!pageSession(req)) {
			res.redirect(`/auth/login?torna=${encodeURIComponent(req.originalUrl)}`)
			return
		}
		res.type('html').set('Cache-Control', 'no-cache').send(indexHtml)
	})
	return router
}

/** Le poche cose dell'app che Subsonic non prevede. Same credentials as /rest
 *  (authenticate): the browser's session from the same site, or a device's
 *  app password as Subsonic u + t/s, which the native yG Music app sends.
 *  Query credentials are not ambient like a cookie, so no CSRF concern. */
function apiRouter() {
	const api = express.Router()
	api.use((req, res, next) => {
		try {
			req.user = authenticate(req)
		} catch {
			return void res.status(401).json({ error: 'sessione' })
		}
		next()
	})

	// chi e' collegato: l'iniziale in cima alla Home e il menu
	api.get('/io', (req, res) => {
		res.json({
			username: req.user!.username,
			avatar: req.user!.avatar ?? null,
			admin: req.user!.is_admin === 1,
			connect: connectEnabled(req.user!.id),
			explicit: library.explicitAllowed(req.user!.id),
			// the search pause is a server setting: it is Deezer's quota it protects
			searchTypingMs: param('searchTypingMs'),
			likedGenresMin: param('likedGenresMin'),
			likedGenresMax: param('likedGenresMax'),
			wordLyricsRetryMs: param('wordLyricsRetryMs'),
			// skipping fast: the next songs the server fetches into its cache (yG Music prefetch.ts warm)
			warmAhead: param('warmAhead')
		})
	})

	// Le statistiche d'ascolto dell'utente (le stesse del pannello, stats.ts),
	// senza le parti che parlano degli altri utenti.
	api.get('/statistiche', (req, res) => {
		const p = stats.period(String(req.query.range ?? '30d')) ?? stats.period('30d')!
		const r = stats.report(req.user!.id, p)
		res.json({ range: r.range, overview: r.overview, lifetime: r.lifetime, top: r.top, pulse: r.pulse, clock: r.clock })
	})

	// la Home: recenti veri, consigli e classifiche (home.ts). `seme` sono gli
	// artisti che l'app ha appena suonato.
	api.get('/home', async (req, res) => {
		const seeds = ([] as unknown[]).concat(req.query.seme ?? []).map(String).slice(0, 5)
		res.json(await home(req.user!.id, seeds))
	})

	jam.memberRoutes(api, songs)
	// "Recently played": the user's own listens as songs, each with when (listens.history)
	api.get('/ascoltati', async (req, res) => {
		const rows = history(req.user!.id)
		const tracks = new Map(library.load<catalog.CTrack>([...new Set(rows.map((r) => r.id))]).map((t) => [t.id, t]))
		const known = rows.filter((r) => tracks.has(r.id))
		const list = await songs(req.user!.id, known.map((r) => tracks.get(r.id)!))
		res.json(known.map((r, i) => ({ at: r.at, song: list[i] })))
	})

	// only canonical sources (mixes.contextKey): odd spellings would bypass the daily cache
	api.use(['/smart/:contesto', '/consigliati/:contesto'], (req, res, next) => {
		if (!mixes.contextKey(String(req.params.contesto))) return void res.status(404).json({ error: 'contesto' })
		next()
	})
	api.get('/smart/:contesto', async (req, res) => {
		const picks = await mixes.smartPicks(req.user!, req.params.contesto).catch(() => undefined)
		if (!picks) return void res.status(503).json({ error: 'consigli' })
		res.json({ song: await songs(req.user!.id, picks) })
	})
	api.get('/smart/:contesto/simili/:id', async (req, res) => {
		const more = await mixes.smartMore(req.user!, req.params.contesto, req.params.id).catch(() => undefined)
		if (!more) return void res.status(503).json({ error: 'consigli' })
		res.json({ song: await songs(req.user!.id, more) })
	})
	// "Recommended" under an own playlist (mixes.recommended); ?pagina= counts the Refreshes
	api.get('/consigliati/:contesto', async (req, res) => {
		const page = Math.max(0, Math.min(1000, Number(req.query.pagina) || 0))
		const songs_ = await mixes.recommended(req.user!, req.params.contesto, page).catch(() => undefined)
		if (!songs_) return void res.status(503).json({ error: 'consigli' })
		res.json({ song: await songs(req.user!.id, songs_) })
	})
	// Autoplay when the queue runs out (mixes.autoplay): ?brani= the last songs played, ?escludi= the queue
	api.get('/autoplay', async (req, res) => {
		const ids = (name: string, max: number) => String(req.query[name] ?? '').split(',').filter((id) => /^tr-\d{1,16}$/.test(id)).slice(-max)
		const found = await mixes.autoplay(req.user!.id, ids('brani', 10), ids('escludi', 500)).catch(() => undefined)
		if (!found) return void res.status(503).json({ error: 'consigli' })
		res.json({ song: await songs(req.user!.id, found) })
	})
	// "What's New": recent releases of followed artists (mixes.whatsNew)
	api.get('/novita', async (req, res) => {
		const ctx = E.makeCtx(req.user!.id)
		res.json((await mixes.whatsNew(req.user!.id).catch(() => [])).map((a) => E.album(a, ctx)))
	})
	// a genre's editorial playlists for its page (catalog.playlistsByGenre); unknown genre: []
	api.get('/genere/:nome/playlist', async (req, res) => {
		const ctx = E.makeCtx(req.user!.id)
		res.json((await catalog.playlistsByGenre(String(req.params.nome), param('genrePlaylists')).catch(() => [])).map((a) => E.album(a, ctx)))
	})
	// Wrapped (wrapped.ts): 404 outside its weeks or without enough listens, 202 while it is built
	api.get('/wrapped', (req, res) => {
		const w = wrapped.wrappedFor(req.user!.id)
		if (w === 'building') return void res.status(202).json({ building: true })
		if (!w) return void res.status(404).json({ error: 'wrapped' })
		void wrapped.warm(req.user!.id, w)
		res.json({ ...w, opened: wrapped.openedCount(w.year), seen: wrapped.seen(req.user!.id, w.year), storyMs: param('wrappedStorySeconds') * 1000 })
	})
	api.post('/wrapped/aperto', (req, res) => {
		const year = wrapped.wrappedYear()
		if (year === undefined) return void res.status(404).end()
		wrapped.markOpened(req.user!.id, year)
		res.status(204).end()
	})
	api.get('/mix', async (req, res) => {
		const [list, day] = await Promise.all([mixes.mixList(req.user!.id), daylistCard(req.user!.id).catch(() => undefined)])
		// the daylist in a key of its own: the iPhone app 2.0.2 fails on a kind it does not know in its lists
		const saved = day && mixes.savedMixes(req.user!.id).includes(day.id)
		res.json({ ...list, blends: blends.blendCards(req.user!.id), daylist: day ?? null, ...(saved ? { savedDaylist: true } : {}) })
	})
	// Blend (blends.ts): an invite link, its page, accepting, leaving
	api.post('/blend/invito', (req, res) => {
		const token = blends.invite(req.user!.id)
		if (!token) return void res.status(409).json({ error: 'blend' })
		res.json({ token })
	})
	api.get('/blend/invito/:token', (req, res) => {
		const found = blends.inviteOf(String(req.params.token), req.user!.id)
		if (!found) return void res.status(404).json({ error: 'blend' })
		res.json(found)
	})
	api.post('/blend/invito/:token', (req, res) => {
		const id = blends.accept(String(req.params.token), req.user!.id)
		if (!id) return void res.status(404).json({ error: 'blend' })
		res.json({ id })
	})
	api.delete('/blend/:id', (req, res) => {
		res.status(blends.leave(String(req.params.id), req.user!.id) ? 204 : 404).end()
	})
	api.get('/mix/:id', async (req, res) => {
		if (blends.blendKey(req.params.id)) {
			const b = await blends.blendMix(req.user!.id, req.params.id)
			if (!b) return void res.status(404).json({ error: 'mix' })
			const list = await songs(req.user!.id, b.songs.map((s) => s.track))
			// not Subsonic: who brought each song, for the faces on the rows
			return void res.json({ ...b, songs: list.map((x, i) => ({ ...x, blendBy: b.songs[i]!.by })), saved: true })
		}
		const found = req.params.id === mixes.DAYLIST ? await daylist(req.user!.id) : await mixes.mix(req.user!.id, req.params.id)
		if (!found) return void res.status(404).json({ error: 'mix' })
		res.json({ ...found, songs: await songs(req.user!.id, found.songs), saved: mixes.savedMixes(req.user!.id).includes(found.id) })
	})
	api.post('/mix/:id/salva', async (req, res) => {
		res.status((await mixes.saveMix(req.user!.id, req.params.id, true)) ? 204 : 404).end()
	})
	api.delete('/mix/:id/salva', async (req, res) => {
		await mixes.saveMix(req.user!.id, req.params.id, false)
		res.status(204).end()
	})

	/* Hidden songs (Settings lists them, each can come back): Smart Shuffle's "−" per playlist,
	 * and Spotify's hiding (library.ts): "salta:<list>", snoozed ("rimanda", until it expires),
	 * excluded from the taste profile ("gusto" songs, "gusto-playlist" own playlists). */
	api.get('/nascosti', async (req, res) => {
		const now = Date.now()
		const rows = library.hiddenAll(req.user!.id).filter((r) => r.context !== library.SNOOZE || r.at >= now - param('snoozeDays') * 86_400_000)
		const tracks = new Map(library.load<catalog.CTrack>(rows.map((r) => r.id)).map((t) => [t.id, t]))
		const ctx = E.makeCtx(req.user!.id)
		// a local playlist's name only if the user may see it (playlists.get applies the read rules)
		const name = (id: string) => (/^\d+$/.test(id) ? playlists.get(id, req.user!)?.playlist : catalog.cached<catalog.CAlbum>(id, true))?.name
		res.json({
			snoozeDays: param('snoozeDays'),
			rows: rows.flatMap((r): object[] => {
				if (r.context === library.TASTE_PLAYLIST) return [{ context: r.context, playlist: { id: r.id, name: name(r.id) ?? '' } }]
				const t = tracks.get(r.id)
				if (!t) return []
				const list = r.context.startsWith('salta:') ? r.context.slice(6) : r.context
				return [{ context: r.context, song: E.song(t, ctx), where: name(list) }]
			})
		})
	})
	const hiddenBody = (req: express.Request) => {
		const { contesto, id } = (req.body ?? {}) as { contesto?: unknown; id?: unknown }
		if (typeof contesto !== 'string' || typeof id !== 'string') return undefined
		const track = /^tr-[1-9]\d{0,15}$/.test(id)
		if (contesto === library.TASTE_PLAYLIST) {
			try {
				return /^[1-9]\d{0,15}$/.test(id) && writable(id, req.user!) ? { contesto, id } : undefined
			} catch {
				return undefined
			}
		}
		const known =
			contesto === library.SNOOZE || contesto === library.TASTE || !!mixes.contextKey(contesto) ||
			(contesto.startsWith('salta:') && (!!mixes.contextKey(contesto.slice(6)) || /^al-[1-9]\d{0,15}$/.test(contesto.slice(6))))
		return known && track ? { contesto, id } : undefined
	}
	api.post('/nascosti', (req, res) => {
		const b = hiddenBody(req)
		if (!b) return void res.status(400).json({ error: 'contesto e id' })
		if (!library.hide(req.user!.id, b.contesto, b.id)) return void res.status(409).json({ error: 'troppi' })
		res.status(204).end()
	})
	api.delete('/nascosti', (req, res) => {
		const b = hiddenBody(req)
		if (!b) return void res.status(400).json({ error: 'contesto e id' })
		library.unhide(req.user!.id, b.contesto, b.id)
		res.status(204).end()
	})

	// gli ascolti di Spotify nella pagina di un artista (spotify.ts)
	api.get('/artista/:id/ascolti', async (req, res) => {
		const found: Awaited<ReturnType<typeof artistStats>> = await artistStats(req.params.id).catch(() => ({ plays: {} }))
		// an empty answer (a source down, not matched yet) is asked again, not kept an hour by the browser
		res.set('Cache-Control', found.listeners === undefined && !found.header ? 'no-store' : 'private, max-age=3600')
		res.json(found)
	})

	// il video in loop di Spotify dietro al player, quando c'e' (spotify.ts)
	api.get('/brano/:id/canvas', async (req, res) => {
		const url = await canvas(req.params.id)
		res.set('Cache-Control', `private, max-age=${url ? 86400 : 3600}`)
		res.json(url ? { url } : {})
	})

	// who performs, wrote and produced a track, from Spotify (spotify.ts)
	api.get('/brano/:id/crediti', async (req, res) => {
		const value = await credits(req.params.id)
		res.set('Cache-Control', `private, max-age=${value ? 86400 : 3600}`)
		res.json(value ?? { people: [], sources: [] })
	})

	// Connect: i dispositivi dell'utente si vedono e si comandano (connect.ts)
	api.use(connectRouter())

	api.post('/playlist/:id/copertina', express.raw({ type: ['image/jpeg', 'image/png'], limit: MAX_COVER }), (req, res) => {
		let playlist
		try {
			playlist = writable(String(req.params.id), req.user!)
		} catch {
			return void res.status(404).json({ error: 'playlist' })
		}
		if (!Buffer.isBuffer(req.body) || !isImage(req.body)) return void res.status(400).json({ error: 'immagine' })
		saveCover(playlist.id, req.body)
		res.json({ coverArt: `pl-${playlist.id}` })
	})
	return api
}
