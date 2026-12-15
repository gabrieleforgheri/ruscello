import { Router, type Request, type RequestHandler, type Response } from 'express'
import { coverExists, coverFile } from '../covers.ts'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { requireAuth } from './auth.ts'
import { ERR, SubsonicError, missing, notFound, send, sendError } from './response.ts'
import * as E from './entities.ts'
import * as catalog from '../catalog.ts'
import * as library from '../library.ts'
import * as cache from '../cache.ts'
import * as download from '../download.ts'
import { defaultQuality, fetchStream } from '../deezer.ts'
import { cutBytes, cutFlac, cutSize, type Read } from '../flaccut.ts'
import { lyricsFor, type Line, type Lrc } from '../lyrics.ts'
import { requestedQuality, type Quality } from '../quality.ts'
import { getSetting, param } from '../db.ts'
import * as playlists from '../playlists.ts'
import * as listens from '../listens.ts'
import { artistPhoto, spotifyCover } from '../spotify.ts'
import { norm } from '../rank.ts'


const str = (req: Request, name: string) => {
	const v = (req.query as Record<string, unknown>)[name]
	return typeof v === 'string' ? v : Array.isArray(v) ? String(v[0]) : undefined
}
const num = (req: Request, name: string, fallback?: number) => {
	const v = str(req, name)
	const n = v === undefined ? NaN : Number(v)
	return Number.isFinite(n) ? n : fallback
}
const bool = (req: Request, name: string) => str(req, name) === 'true'
const many = (req: Request, name: string): string[] => {
	const v = (req.query as Record<string, unknown>)[name]
	if (v === undefined) return []
	return (Array.isArray(v) ? v : [v]).map(String)
}
const required = (req: Request, name: string) => {
	const v = str(req, name)
	if (v === undefined || v === '') throw missing(name)
	return v
}

/** Ogni brano mandato a un client passa da qui: si completa con tutti i suoi
 *  artisti (vedi catalog.withArtists) e poi si traduce in Subsonic. */
async function songs(tracks: catalog.CTrack[], ctx: E.Ctx) {
	return (await catalog.withArtists(tracks)).map((t) => E.song(t, ctx))
}

const wrap =
	(fn: (req: Request, res: Response) => unknown): RequestHandler =>
	(req, res) => {
		Promise.resolve(fn(req, res)).catch((err) => sendError(req, res, err))
	}

export function subsonicRouter(): Router {
	const router = Router()
	// L'estensione formPost permette ai client di mandare i parametri in POST:
	// li uniamo alla query cosi' gli handler leggono da un posto solo.
	router.use((req, _res, next) => {
		if (req.body && typeof req.body === 'object')
			Object.defineProperty(req, 'query', { value: { ...req.query, ...req.body }, configurable: true })
		next()
	})
	const routes = new Map<string, RequestHandler>()
	// ultima ricerca in corso per utente e app: vedi `search` qui sotto
	const latestSearch = new Map<string, { query: string; ctl: AbortController }>()
	const on = (name: string, fn: (req: Request, res: Response) => unknown) => routes.set(name, wrap(fn))

	/* ---------- sistema ---------- */

	on('ping', (req, res) => send(req, res))
	on('getLicense', (req, res) => send(req, res, { license: { valid: true } }))
	on('getOpenSubsonicExtensions', (req, res) =>
		send(req, res, {
			openSubsonicExtensions: [
				{ name: 'songLyrics', versions: [1, 2] },
				{ name: 'formPost', versions: [1] }
			]
		})
	)
	// Niente scansione: la libreria non e' su disco.
	on('getScanStatus', (req, res) =>
		send(req, res, { scanStatus: { scanning: false, count: catalog.entityCount() } })
	)
	on('startScan', (req, res) =>
		send(req, res, { scanStatus: { scanning: false, count: catalog.entityCount() } })
	)
	on('getUser', (req, res) => send(req, res, { user: userInfo(req) }))
	on('getUsers', (req, res) => send(req, res, { users: { user: [userInfo(req)] } }))
	on('getAvatar', (_req, res) => res.status(404).end())

	/* ---------- navigazione ---------- */

	on('getMusicFolders', (req, res) =>
		send(req, res, { musicFolders: { musicFolder: [{ id: 1, name: getSetting('serverName') }] } })
	)

	on('getIndexes', (req, res) => {
		const ctx = E.makeCtx(req.user!.id)
		const artists = library.load<catalog.CArtist>(library.libraryArtistIds(req.user!.id))
		send(req, res, {
			indexes: {
				lastModified: Date.now(),
				ignoredArticles: getSetting('ignoredArticles'),
				index: groupByInitial(artists, (a) => E.artist(a, ctx))
			}
		})
	})

	on('getArtists', (req, res) => {
		const ctx = E.makeCtx(req.user!.id)
		const artists = library.load<catalog.CArtist>(library.libraryArtistIds(req.user!.id))
		send(req, res, {
			artists: {
				ignoredArticles: getSetting('ignoredArticles'),
				index: groupByInitial(artists, (a) => E.artist(a, ctx))
			}
		})
	})

	on('getArtist', async (req, res) => {
		const id = required(req, 'id')
		const found = await catalog.getArtist(id)
		if (!found) throw notFound('Artista non trovato')
		const ctx = E.makeCtx(req.user!.id)
		send(req, res, {
			artist: {
				...E.artist(found.artist, ctx, found.albums.length),
				album: found.albums.map((a) => E.album(a, ctx))
			}
		})
	})

	on('getAlbum', async (req, res) => {
		const found = await catalog.getAlbum(required(req, 'id'))
		if (!found) throw notFound('Album non trovato')
		const ctx = E.makeCtx(req.user!.id)
		send(req, res, {
			album: {
				...E.album(found.album, ctx, found.tracks),
				song: await songs(found.tracks, ctx)
			}
		})
	})

	on('getSong', async (req, res) => {
		// gain=1 (yG Music's volume normalization): also the ReplayGain, one more Deezer call if missing
		const id = required(req, 'id')
		const track = str(req, 'gain') === '1' ? await catalog.getTrackFull(id).catch(() => catalog.getTrack(id)) : await catalog.getTrack(id)
		if (!track) throw notFound('Brano non trovato')
		send(req, res, { song: (await songs([track], E.makeCtx(req.user!.id)))[0] })
	})

	/* Navigazione a cartelle dei client piu' vecchi: artista -> album -> brani. */
	on('getMusicDirectory', async (req, res) => {
		const id = required(req, 'id')
		const parsed = catalog.parseId(id)
		const ctx = E.makeCtx(req.user!.id)
		if (parsed?.kind === 'artist') {
			const found = await catalog.getArtist(id)
			if (!found) throw notFound('Artista non trovato')
			send(req, res, {
				directory: {
					id,
					name: found.artist.name,
					child: found.albums.map((a) => E.albumAsChild(a, ctx))
				}
			})
			return
		}
		if (parsed?.kind === 'album' || parsed?.kind === 'playlist') {
			const found = await catalog.getAlbum(id)
			if (!found) throw notFound('Album non trovato')
			send(req, res, {
				directory: {
					id,
					parent: found.album.artistId || undefined,
					name: found.album.name,
					child: await songs(found.tracks, ctx)
				}
			})
			return
		}
		throw notFound('Cartella non trovata')
	})

	on('getGenres', async (req, res) => send(req, res, { genres: { genre: await catalog.genreCounts() } }))

	const artistInfo = async (req: Request, res: Response, key: 'artistInfo' | 'artistInfo2') => {
		const id = required(req, 'id')
		const found = await catalog.getArtist(id)
		if (!found) throw notFound('Artista non trovato')
		const ctx = E.makeCtx(req.user!.id)
		const similar = await catalog.getSimilarArtists(id, num(req, 'count', 20))
		const photo = artistPhoto(found.artist)
		send(req, res, {
			[key]: {
				biography: '',
				smallImageUrl: photo,
				mediumImageUrl: photo,
				largeImageUrl: photo,
				similarArtist: similar.map((a) => E.artist(a, ctx))
			}
		})
	}
	on('getArtistInfo', (req, res) => artistInfo(req, res, 'artistInfo'))
	on('getArtistInfo2', (req, res) => artistInfo(req, res, 'artistInfo2'))

	const albumInfo = async (req: Request, res: Response, key: 'albumInfo' | 'albumInfo2') => {
		const found = await catalog.getAlbum(required(req, 'id'))
		if (!found) throw notFound('Album non trovato')
		send(req, res, {
			[key]: {
				smallImageUrl: found.album.cover,
				mediumImageUrl: found.album.cover,
				largeImageUrl: found.album.cover
			}
		})
	}
	on('getAlbumInfo', (req, res) => albumInfo(req, res, 'albumInfo'))
	on('getAlbumInfo2', (req, res) => albumInfo(req, res, 'albumInfo2'))

	const similarSongs = async (req: Request, res: Response, key: 'similarSongs' | 'similarSongs2') => {
		const id = required(req, 'id')
		const count = num(req, 'count', 50)!
		const ctx = E.makeCtx(req.user!.id)
		const seed = catalog.parseId(id)
		let artistIds: string[] = []
		if (seed?.kind === 'artist') artistIds = [id]
		else {
			const track = seed?.kind === 'track' ? await catalog.getTrack(id) : undefined
			const album = seed?.kind === 'album' ? (await catalog.getAlbum(id))?.album : undefined
			const base = track?.artistId ?? album?.artistId
			if (base) artistIds = [base]
		}
		const related = artistIds.length ? await catalog.getSimilarArtists(artistIds[0]!, 6) : []
		const pools = await Promise.all([...artistIds, ...related.map((a) => a.id)].map((a) => catalog.getArtistTop(a, 10)))
		send(req, res, { [key]: { song: await songs(pools.flat().slice(0, count), ctx) } })
	}
	on('getSimilarSongs', (req, res) => similarSongs(req, res, 'similarSongs'))
	on('getSimilarSongs2', (req, res) => similarSongs(req, res, 'similarSongs2'))

	on('getTopSongs', async (req, res) => {
		const name = required(req, 'artist')
		const ctx = E.makeCtx(req.user!.id)
		// The spec only passes a name, and the top search hit can be a better-known
		// look-alike ("naska" -> Niska): yG Music also sends the id; other clients
		// get the exact name match when there is one.
		const hits = str(req, 'id') ? [] : (await catalog.search(name, { artists: 5, albums: 0, tracks: 0, playlists: 0 })).artists
		const id = str(req, 'id') || (hits.find((a) => norm(a.name) === norm(name)) ?? hits[0])?.id
		const tracks = id ? await catalog.artistPopular(id, num(req, 'count', 50)) : []
		send(req, res, { topSongs: { song: await songs(tracks, ctx) } })
	})

	on('getVideos', (req, res) => send(req, res, { videos: {} }))
	on('getPodcasts', (req, res) => send(req, res, { podcasts: {} }))
	on('getInternetRadioStations', (req, res) => send(req, res, { internetRadioStations: {} }))
	on('getBookmarks', (req, res) => send(req, res, { bookmarks: {} }))
	on('getNowPlaying', (req, res) => send(req, res, { nowPlaying: {} }))

	/* ---------- liste ---------- */

	const albumList = async (req: Request, res: Response, key: 'albumList' | 'albumList2') => {
		const type = str(req, 'type') ?? 'alphabeticalByName'
		const size = Math.min(500, num(req, 'size', 10)!)
		const offset = num(req, 'offset', 0)!
		const ctx = E.makeCtx(req.user!.id)
		const albums = await listAlbums(req.user!.id, type, size, offset, req)
		const shape = key === 'albumList' ? (a: catalog.CAlbum) => E.albumAsChild(a, ctx) : (a: catalog.CAlbum) => E.album(a, ctx)
		send(req, res, { [key]: { album: albums.map(shape) } })
	}
	on('getAlbumList', (req, res) => albumList(req, res, 'albumList'))
	on('getAlbumList2', (req, res) => albumList(req, res, 'albumList2'))

	on('getRandomSongs', async (req, res) => {
		const size = Math.min(500, num(req, 'size', 10)!)
		const ctx = E.makeCtx(req.user!.id)
		const mine = library.load<catalog.CTrack>(library.libraryTrackIds(req.user!.id))
		const pool = mine.length >= size ? mine : [...mine, ...(await catalog.charts()).tracks]
		send(req, res, { randomSongs: { song: await songs(shuffle(pool).slice(0, size), ctx) } })
	})

	on('getSongsByGenre', async (req, res) => {
		const genre = required(req, 'genre')
		const ctx = E.makeCtx(req.user!.id)
		const found = await catalog.tracksByGenre(genre, Math.min(500, num(req, 'count', 10)!), num(req, 'offset', 0)!)
		send(req, res, { songsByGenre: { song: await songs(found, ctx) } })
	})

	const starred = async (req: Request, res: Response, key: 'starred' | 'starred2') => {
		const ctx = E.makeCtx(req.user!.id)
		const ids = [...ctx.starred.keys()]
		send(req, res, {
			[key]: {
				artist: library.load<catalog.CArtist>(ids.filter((i) => i.startsWith('ar-'))).map((a) => E.artist(a, ctx)),
				album: library
					.load<catalog.CAlbum>(ids.filter((i) => i.startsWith('al-')))
					.map((a) => (key === 'starred' ? E.albumAsChild(a, ctx) : E.album(a, ctx))),
				song: await songs(library.load<catalog.CTrack>(ids.filter((i) => i.startsWith('tr-'))), ctx)
			}
		})
	}
	on('getStarred', (req, res) => starred(req, res, 'starred'))
	on('getStarred2', (req, res) => starred(req, res, 'starred2'))

	/* ---------- ricerca (tutto Deezer) ---------- */

	const search = async (req: Request, res: Response, key: 'searchResult2' | 'searchResult3') => {
		const query = (str(req, 'query') ?? '').replace(/^"|"$/g, '')
		const ctx = E.makeCtx(req.user!.id)
		// Paginazione: "Show More" o lo scorrimento chiedono la pagina dopo con
		// songOffset/albumOffset/artistOffset. Si calcola la classifica fino a
		// offset+count e si restituisce solo la fetta chiesta: ignorare l'offset
		// ripresentava sempre la prima pagina.
		const page = (name: 'artist' | 'album' | 'song', fallback: number) => {
			const count = Math.max(0, num(req, `${name}Count`, fallback)!)
			const offset = Math.max(0, num(req, `${name}Offset`, 0)!)
			return { offset, count, end: offset + count }
		}
		const artistPage = page('artist', param('searchArtistCount'))
		const albumPage = page('album', param('searchAlbumCount'))
		const songPage = page('song', param('searchLimit'))
		// Una ricerca nuova, con un testo diverso, dalla stessa app dello stesso
		// utente annulla quella precedente: e' chi sta digitando, e la vecchia non
		// la guardera' nessuno. Stesso testo non annulla: alcuni client mandano
		// piu' ricerche uguali in parallelo, una per sezione.
		const searcher = `${req.user!.id}|${str(req, 'c') ?? ''}`
		const previous = latestSearch.get(searcher)
		if (previous && previous.query !== query) previous.ctl.abort()
		const ctl = previous?.query === query ? previous.ctl : new AbortController()
		latestSearch.set(searcher, { query, ctl })
		let result: catalog.SearchResult
		try {
			result = await catalog.search(
				query,
				{ artists: artistPage.end, albums: albumPage.end, tracks: songPage.end },
				ctl.signal
			)
		} catch (err) {
			if (!ctl.signal.aborted) throw err
			send(req, res, { [key]: {} })
			return
		} finally {
			if (latestSearch.get(searcher)?.ctl === ctl) latestSearch.delete(searcher)
		}
		// searchResult2/3 non hanno una categoria per le playlist: quelle di Deezer
		// escono fra gli album, dove sono sfogliabili e riproducibili. Se la query
		// e' un genere o un'atmosfera vanno davanti: e' quello che si cercava.
		const albums = result.theme ? [...result.playlists, ...result.albums] : [...result.albums, ...result.playlists]
		const slice = <T,>(items: T[], p: { offset: number; end: number }) => items.slice(p.offset, p.end)
		send(req, res, {
			[key]: {
				artist: slice(result.artists, artistPage).map((a) =>
					key === 'searchResult2' ? { id: a.id, name: a.name } : E.artist(a, ctx)
				),
				album: slice(albums, albumPage).map((a) => (key === 'searchResult2' ? E.albumAsChild(a, ctx) : E.album(a, ctx))),
				// not Subsonic: songs Spotify found by their lyrics, labelled by yG Music (clients ignore it)
				song: (await songs(slice(result.tracks, songPage), ctx)).map((x) => (result.lyricMatches?.includes(String(x.id)) ? { ...x, lyricsMatch: true } : x)),
				// not Subsonic: Deezer's playlists apart, for yG Music's "Playlist" chip (clients ignore it)
				...(key === 'searchResult3' && songPage.offset === 0 ? { playlist: result.playlists.map((a) => E.album(a, ctx)) } : {})
			}
		})
	}
	on('search2', (req, res) => search(req, res, 'searchResult2'))
	on('search3', (req, res) => search(req, res, 'searchResult3'))

	/* ---------- playlist ---------- */

	on('getPlaylists', (req, res) => {
		const ctx = E.makeCtx(req.user!.id)
		const starredDz = library.load<catalog.CAlbum>([...ctx.starred.keys()].filter((i) => i.startsWith('dp-')))
		send(req, res, {
			playlists: {
				playlist: [
					...playlists.listFor(req.user!).map((p) => playlists.toSubsonic(p, ctx)),
					...starredDz.map((a) => playlists.dzToSubsonic(a, ctx))
				]
			}
		})
	})

	on('getPlaylist', async (req, res) => {
		const id = required(req, 'id')
		const ctx = E.makeCtx(req.user!.id)
		if (catalog.parseId(id)?.kind === 'playlist') {
			const dz = await catalog.getAlbum(id)
			if (!dz) throw notFound('Playlist non trovata')
			send(req, res, {
				playlist: {
					...playlists.dzToSubsonic(dz.album, ctx),
					songCount: dz.tracks.length,
					duration: dz.tracks.reduce((n, t) => n + t.duration, 0),
					entry: await songs(dz.tracks, ctx)
				}
			})
			return
		}
		const found = playlists.get(id, req.user!, str(req, 'chiave'))
		if (!found) throw notFound('Playlist non trovata')
		send(req, res, {
			playlist: {
				...playlists.toSubsonic(found.playlist, ctx, str(req, 'chiave')),
				entry: await songs(found.tracks, ctx)
			}
		})
	})

	on('createPlaylist', async (req, res) => {
		const id = str(req, 'playlistId')
		const name = str(req, 'name')
		const songIds = many(req, 'songId')
		await catalog.ensureTracks(songIds)
		const playlistId = id
			? (playlists.replace(id, req.user!, name, songIds), id)
			: playlists.create(req.user!, name ?? 'Nuova playlist', songIds)
		const found = playlists.get(playlistId, req.user!)!
		const ctx = E.makeCtx(req.user!.id)
		send(req, res, {
			playlist: {
				...playlists.toSubsonic(found.playlist, ctx),
				entry: await songs(found.tracks, ctx)
			}
		})
	})

	on('updatePlaylist', async (req, res) => {
		const id = required(req, 'playlistId')
		const toAdd = many(req, 'songIdToAdd')
		await catalog.ensureTracks(toAdd)
		playlists.update(id, req.user!, {
			name: str(req, 'name'),
			comment: str(req, 'comment'),
			public: str(req, 'public') === undefined ? undefined : bool(req, 'public'),
			add: toAdd,
			removeIndexes: many(req, 'songIndexToRemove').map(Number)
		})
		send(req, res)
	})

	on('deletePlaylist', (req, res) => {
		playlists.remove(required(req, 'id'), req.user!)
		send(req, res)
	})

	/* ---------- annotazioni ---------- */

	const starIds = (req: Request) => [...many(req, 'id'), ...many(req, 'albumId'), ...many(req, 'artistId')]
	on('star', async (req, res) => {
		const ids = starIds(req)
		await catalog.ensureTracks(ids.filter((i) => i.startsWith('tr-')))
		// una playlist Deezer preferita deve restare in elenco anche se non e'
		// mai passata da una ricerca: senza metadati in cache sparirebbe.
		// Albums and artists too: an old page may show one pruneEntities has removed
		await Promise.all(
			ids
				.filter((i) => /^(dp|al|ar)-/.test(i) && !catalog.cached(i, true))
				.map((i) => (i.startsWith('ar-') ? catalog.getArtist(i) : catalog.getAlbum(i)).catch(() => undefined))
		)
		for (const id of ids) library.star(req.user!.id, id)
		send(req, res)
	})
	on('unstar', (req, res) => {
		for (const id of starIds(req)) library.unstar(req.user!.id, id)
		send(req, res)
	})
	on('setRating', async (req, res) => {
		const id = required(req, 'id')
		await catalog.ensureTracks([id])
		library.setRating(req.user!.id, id, num(req, 'rating', 0)!)
		send(req, res)
	})

	// Lo scrobble finale (submission=true) non fa un ascolto: quando un brano
	// conta lo decide il server, uguale per ogni client (vedi listens.ts).
	// "Sto riproducendo" invece dice quale brano suona.
	on('scrobble', async (req, res) => {
		if (str(req, 'submission') === 'false')
			for (const id of many(req, 'id')) {
				const track = await catalog.getTrack(id).catch(() => undefined)
				if (track) listens.announced(req.user!, track, str(req, 'c'), req.device, Date.now(), privateSession(req))
			}
		send(req, res)
	})
	// OpenSubsonic: posizione e stato (starting, playing, paused, stopped)
	on('reportPlayback', async (req, res) => {
		const track = await catalog.getTrack(required(req, 'mediaId')).catch(() => undefined)
		if (track)
			listens.reported(req.user!, track, num(req, 'positionMs', 0)!, str(req, 'state') ?? '', str(req, 'c'), req.device, Date.now(), privateSession(req))
		send(req, res)
	})

	on('savePlayQueue', (req, res) => {
		void catalog.ensureTracks(many(req, 'id')).catch(() => {})
		playlists.savePlayQueue(req.user!.id, {
			current: str(req, 'current'),
			position: num(req, 'position', 0)!,
			ids: many(req, 'id'),
			changedBy: str(req, 'c') ?? 'unknown'
		})
		send(req, res)
	})

	on('getPlayQueue', async (req, res) => {
		const queue = playlists.loadPlayQueue(req.user!.id)
		if (!queue) {
			send(req, res)
			return
		}
		const ctx = E.makeCtx(req.user!.id)
		send(req, res, {
			playQueue: {
				current: queue.current,
				position: queue.position,
				username: req.user!.username,
				changed: new Date(queue.changed).toISOString(),
				changedBy: queue.changedBy,
				entry: await songs(library.load<catalog.CTrack>(queue.ids), ctx)
			}
		})
	})

	/* ---------- media ---------- */

	on('stream', (req, res) => streamTrack(req, res))
	on('download', (req, res) => streamTrack(req, res))
	on('getCoverArt', (req, res) => coverArt(req, res))
	on('getLyrics', (req, res) => lyricsByName(req, res))
	on('getLyricsBySongId', (req, res) => lyricsById(req, res))

	for (const [name, handler] of routes) {
		router.get(`/${name}`, requireAuth, handler)
		router.get(`/${name}.view`, requireAuth, handler)
		router.post(`/${name}`, requireAuth, handler)
		router.post(`/${name}.view`, requireAuth, handler)
	}

	// Un metodo che il server non offre e' un errore generico (0), non "dato non
	// trovato" (70). Non e' solo questione di codici: Feishin mostra un riquadro
	// d'errore per ogni risposta fallita tranne quelle con codice 0, e sonda
	// jukeboxControl a ogni accesso per scoprire se il jukebox c'e'.
	router.use((req, res) => {
		sendError(req, res, new SubsonicError(ERR.GENERIC, `Metodo non supportato: ${req.path}`))
	})

	return router
}

/* ---------- helper ---------- */

function userInfo(req: Request) {
	const u = req.user!
	return {
		username: u.username,
		email: '',
		scrobblingEnabled: true,
		adminRole: !!u.is_admin,
		settingsRole: !!u.is_admin,
		downloadRole: true,
		uploadRole: false,
		playlistRole: true,
		coverArtRole: true,
		commentRole: false,
		podcastRole: false,
		streamRole: true,
		jukeboxRole: false,
		shareRole: false,
		videoConversionRole: false,
		folder: [1]
	}
}

function groupByInitial<T extends { name: string }>(items: T[], shape: (item: T) => object) {
	const buckets = new Map<string, object[]>()
	const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name))
	for (const item of sorted) {
		const first = item.name.trim().charAt(0).toUpperCase()
		const key = /[A-Z]/.test(first) ? first : '#'
		if (!buckets.has(key)) buckets.set(key, [])
		buckets.get(key)!.push(shape(item))
	}
	return [...buckets].map(([name, artist]) => ({ name, artist }))
}

function shuffle<T>(items: T[]): T[] {
	const out = [...items]
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1))
		;[out[i], out[j]] = [out[j]!, out[i]!]
	}
	return out
}

async function listAlbums(
	userId: number,
	type: string,
	size: number,
	offset: number,
	req: Request
): Promise<catalog.CAlbum[]> {
	// Il genere non e' un filtro sulla libreria: e' una sezione da
	// sfogliare, quindi arriva dalle classifiche Deezer di quel genere.
	if (type === 'byGenre') return catalog.albumsByGenre(str(req, 'genre') ?? '', size, offset)

	const stats = library.playStatsBy(userId, 'albumId')
	const stars = library.starredIds(userId)
	let albums = library.load<catalog.CAlbum>(library.libraryAlbumIds(userId))

	switch (type) {
		case 'starred':
			albums = albums.filter((a) => stars.has(a.id))
			break
		case 'frequent':
			albums.sort((a, b) => (stats.get(b.id)?.count ?? 0) - (stats.get(a.id)?.count ?? 0))
			break
		case 'recent':
			albums.sort((a, b) => (stats.get(b.id)?.last ?? 0) - (stats.get(a.id)?.last ?? 0))
			break
		case 'newest':
			albums.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
			break
		case 'highest':
			albums.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
			break
		case 'alphabeticalByArtist':
			albums.sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
			break
		case 'byYear': {
			const from = num(req, 'fromYear', 0)!
			const to = num(req, 'toYear', 9999)!
			const lo = Math.min(from, to)
			const hi = Math.max(from, to)
			albums = albums.filter((a) => a.year !== undefined && a.year >= lo && a.year <= hi)
			albums.sort((a, b) => (from <= to ? (a.year ?? 0) - (b.year ?? 0) : (b.year ?? 0) - (a.year ?? 0)))
			break
		}
		case 'random':
			albums = shuffle(albums)
			break
		default:
			albums.sort((a, b) => a.name.localeCompare(b.name))
	}

	// La libreria si popola con l'uso: finche' e' vuota mostriamo le chart
	// Deezer, cosi' il client non apre su una schermata vuota.
	if (albums.length === 0 && ['random', 'newest', 'frequent', 'recent', 'highest'].includes(type)) {
		albums = (await catalog.charts()).albums
		if (type === 'random') albums = shuffle(albums)
	}
	return albums.slice(offset, offset + size)
}

/* ---------- streaming ---------- */

function parseRange(header: string | undefined, size: number) {
	const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
	if (!m || (m[1] === '' && m[2] === '')) return undefined
	// forma a suffisso: "gli ultimi N byte"
	if (m[1] === '') return { start: Math.max(0, size - Number(m[2])), end: size - 1 }
	return { start: Number(m[1]), end: m[2] ? Math.min(Number(m[2]), size - 1) : size - 1 }
}

/** Un client che stacca a meta' brano non e' un errore da riportare. */
async function pump(res: Response, chunks: AsyncGenerator<Buffer> | Readable) {
	try {
		await pipeline(chunks instanceof Readable ? chunks : Readable.from(chunks), res)
	} catch (err) {
		if (!res.destroyed) throw err
	}
}

async function serveFile(req: Request, res: Response, file: cache.Cached) {
	const range = parseRange(req.headers.range, file.size)
	res.setHeader('Accept-Ranges', 'bytes')
	res.setHeader('Content-Type', cache.mimeFor(file.ext))
	if (range) {
		if (range.start >= file.size || range.end < range.start) {
			res.status(416).setHeader('Content-Range', `bytes */${file.size}`).end()
			return
		}
		res.status(206)
		res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`)
		res.setHeader('Content-Length', range.end - range.start + 1)
		return pump(res, createReadStream(file.path, { start: range.start, end: range.end }))
	}
	res.setHeader('Content-Length', file.size)
	await pump(res, createReadStream(file.path))
}

/** Dietro Cloudflare e NPM l'indirizzo del socket e' quello del proxy. */
const clientIp = (req: Request) =>
	String(req.headers['cf-connecting-ip'] ?? '') ||
	String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() ||
	req.socket.remoteAddress

/** yG Music's private session (privata=1 on stream, scrobble, reportPlayback), like Spotify's:
 *  what plays is not a listen, so history, stats, Home and mixes do not see it; the admin's
 *  "listening now" still does (security review 07/10/2026). */
const privateSession = (req: Request) => str(req, 'privata') === '1'

async function streamTrack(req: Request, res: Response) {
	const id = required(req, 'id')
	const parsed = catalog.parseId(id)
	if (parsed?.kind !== 'track') throw notFound('Brano non trovato')
	// tiene i metadati in cache per la libreria. Stale ones are enough for the
	// listens and are refreshed in the background: a cached file must not wait
	// for a Deezer round trip at every song change
	const stale = catalog.cached<catalog.CTrack>(id, true)
	const fresh = catalog.getTrack(id).catch(() => undefined)
	const track = stale ?? (await fresh)
	if (track?.explicit && !library.explicitAllowed(req.user!.id)) throw new SubsonicError(ERR.NOT_AUTHORIZED, 'Contenuti espliciti non consentiti per questo account')

	// La qualita' la sceglie il client con format/maxBitRate; se non chiede
	// niente vale la predefinita del server.
	const quality = requestedQuality(str(req, 'format'), num(req, 'maxBitRate'), defaultQuality())
	const key = cache.token(parsed.deezerId, quality)
	// yG Music native: the stream already cut at this instant (seconds), see serveCut
	const offsetMs = Math.round((num(req, 'timeOffset') ?? 0) * 1000)
	// per "in ascolto ora" e per gli ascolti dei client che non fanno scrobble
	// il byte da cui riparte il client, sulla dimensione del file, stima il
	// punto del brano: Subsonic non ha un campo per l'avanzamento
	const heard = (ext: string, from: 'cache' | 'deezer', size?: number, delivered = quality) => {
		const byte = size ? (parseRange(req.headers.range, size)?.start ?? 0) : 0
		if (track)
			listens.streamed(req.user!, track, {
				client: str(req, 'c'),
				device: req.device,
				quality: ext === 'flac' ? 'flac' : delivered === 'flac' ? 'mp3_320' : delivered,
				from,
				ip: clientIp(req),
				ahead: str(req, 'ahead') === '1',
				private: privateSession(req),
				offset: offsetMs > 0 ? Math.round(offsetMs / 1000) : size && byte < size ? Math.round((byte / size) * (track.duration || 0)) : 0
			})
	}

	// finche' la risposta e' aperta la traccia non puo' essere spazzata via
	cache.acquire(key)
	res.on('close', () => cache.release(key))

	const hit = cache.find(parsed.deezerId, quality, true)
	if (hit) {
		// a cut that is refused is not a listen: it is counted once the cut is found
		if (offsetMs > 0) return serveCut(req, res, { ext: hit.ext, size: hit.size, read: (start, end) => createReadStream(hit.path, { start, end }) }, offsetMs, () => heard(hit.ext, 'cache', hit.size))
		heard(hit.ext, 'cache', hit.size)
		return serveFile(req, res, hit)
	}

	// Traccia fredda: si serve dal download in corso, senza aspettare che finisca.
	const dl = await download.begin(parsed.deezerId, quality)
	// un account free consegna meno di quanto chiesto e il file finisce sotto
	// l'altra chiave: anche quella non si spazza mentre la si serve
	if (dl.key !== key) {
		cache.acquire(dl.key)
		res.on('close', () => cache.release(dl.key))
	}
	if (offsetMs > 0) {
		// without a size there is no file to cut a piece from, and AVPlayer refuses a reply without ranges anyway
		if (dl.size === undefined) throw new SubsonicError(ERR.GENERIC, 'timeOffset: dimensione ignota')
		return serveCut(req, res, { ext: dl.ext, size: dl.size, read: (start, end) => download.read(dl, start, end) }, offsetMs, () => heard(dl.ext, 'deezer', dl.size, dl.quality))
	}
	heard(dl.ext, 'deezer', dl.size, dl.quality)
	res.setHeader('Content-Type', cache.mimeFor(dl.ext))

	if (dl.size === undefined) {
		// Senza una dimensione non si puo' promettere un intervallo: resta il
		// vecchio comportamento, tutto in chunked.
		res.setHeader('Accept-Ranges', 'none')
		await pump(res, download.read(dl, 0, Number.MAX_SAFE_INTEGER))
		return
	}

	res.setHeader('Accept-Ranges', 'bytes')
	const range = parseRange(req.headers.range, dl.size)
	if (range && (range.start >= dl.size || range.end < range.start)) {
		res.status(416).setHeader('Content-Range', `bytes */${dl.size}`).end()
		return
	}
	const start = range?.start ?? 0
	const end = range?.end ?? dl.size - 1
	if (range) {
		res.status(206)
		res.setHeader('Content-Range', `bytes ${start}-${end}/${dl.size}`)
	}
	res.setHeader('Content-Length', end - start + 1)
	await pump(res, download.read(dl, start, end))
}

type Source = { ext: string; size: number; read: Read }

/** `stream?timeOffset=<seconds>`: the song from that instant on, as a file of its own (a new
 *  FLAC header in front of the frames from there, see flaccut.ts), so Range works on it like on
 *  any file. For yG Music native: AVPlayer plays the wrong point after a seek in a FLAC, but
 *  plays a file cut like this exactly. Only FLAC: anything else is refused, and the app waits
 *  for the whole file instead of playing from the wrong place. */
async function serveCut(req: Request, res: Response, src: Source, ms: number, heard: () => void = () => {}) {
	if (src.ext !== 'flac') throw new SubsonicError(ERR.GENERIC, 'timeOffset: solo FLAC')
	const readAt = async (start: number, length: number) => {
		// the client has gone: an empty read ends the walk
		if (res.destroyed) return Buffer.alloc(0)
		const end = Math.min(start + length, src.size) - 1
		const parts: Buffer[] = []
		if (end >= start) for await (const chunk of src.read(start, end)) parts.push(chunk as Buffer)
		return Buffer.concat(parts)
	}
	// ponytail: the cut is found again at every Range request (a few reads); a small memo per
	// track and instant if it ever shows in the load
	// a read error carries the cache path in its message: it must not reach the client
	const cut = await cutFlac(readAt, src.size, ms).catch(() => undefined)
	if (!cut) throw new SubsonicError(ERR.GENERIC, 'timeOffset: punto non trovato')
	heard()
	const size = cutSize(cut, src.size)
	const range = parseRange(req.headers.range, size)
	res.setHeader('Accept-Ranges', 'bytes')
	res.setHeader('Content-Type', cache.mimeFor(src.ext))
	if (range && (range.start >= size || range.end < range.start)) {
		res.status(416).setHeader('Content-Range', `bytes */${size}`).end()
		return
	}
	const start = range?.start ?? 0
	const end = range?.end ?? size - 1
	if (range) {
		res.status(206)
		res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
	}
	res.setHeader('Content-Length', end - start + 1)
	await pump(res, cutBytes(cut, src.read, start, end))
}

export const _test = { serveCut }

async function coverArt(req: Request, res: Response) {
	const id = required(req, 'id')
	const size = num(req, 'size')
	// la copertina scelta dal telefono per una playlist (covers.ts): cambia
	// quando la si sostituisce, quindi si ricontrolla ogni volta
	// only for who can read the playlist: `pl-<id>`, or `pl-<id>.<chiave>` from a share link
	const own = /^pl-(\d+)(?:\.([\w-]+))?$/.exec(id)
	if (own && coverExists(own[1]!)) {
		if (!playlists.canRead(own[1]!, req.user!, own[2])) throw notFound('Copertina non disponibile')
		res.setHeader('Cache-Control', 'no-cache')
		res.sendFile(coverFile(own[1]!))
		return
	}
	const entity =
		catalog.cached<catalog.CTrack | catalog.CAlbum | catalog.CArtist>(id, true) ??
		(catalog.parseId(id)?.kind === 'track' ? await catalog.getTrack(id) : undefined)
	let url = entity?.kind === 'artist' ? artistPhoto(entity) : entity && 'cover' in entity ? entity.cover : undefined
	if (!url && entity && 'albumId' in entity && entity.albumId)
		url = catalog.cached<catalog.CAlbum>(entity.albumId, true)?.cover
	if (!url && entity && entity.kind !== 'artist') url = await spotifyCover(entity)
	if (!url) throw notFound('Copertina non disponibile')
	if (size) url = url.replace(/\/\d+x\d+-/, `/${size}x${size}-`)

	const upstream = await fetch(url)
	if (!upstream.ok) throw notFound('Copertina non disponibile')
	// whole before the reply starts (100-200 kB): one that drops halfway is an error, not half a cover
	const image = Buffer.from(await upstream.arrayBuffer())
	res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'image/jpeg')
	res.setHeader('Cache-Control', 'public, max-age=86400')
	res.send(image)
}

const NO_LYRICS: Lrc = { lines: [], synced: false }

const lyrics = (track: catalog.CTrack) => lyricsFor(track).catch(() => NO_LYRICS)

async function lyricsById(req: Request, res: Response) {
	const id = required(req, 'id')
	const parsed = catalog.parseId(id)
	if (parsed?.kind !== 'track') throw notFound('Brano non trovato')
	const track = await catalog.getTrack(id)
	if (!track) throw notFound('Brano non trovato')
	const lrc = await lyrics(track)
	if (!lrc.lines.length) {
		send(req, res, { lyricsList: {} })
		return
	}
	// songLyrics v2: line ends and word timings only when asked, else the v1 answer
	const enhanced = bool(req, 'enhanced') && lrc.synced
	send(req, res, {
		lyricsList: {
			structuredLyrics: [
				{
					displayArtist: track.artist,
					displayTitle: track.title,
					lang: 'xxx',
					offset: 0,
					synced: lrc.synced,
					...(enhanced && { kind: 'main' }),
					line: lrc.lines.map((l) => ({ start: l.startTimeMs, ...(enhanced && l.startTimeMs !== undefined && l.endTimeMs !== undefined && { end: l.endTimeMs }), value: l.text })),
					...(enhanced && lrc.lines.some((l) => l.words) && { cueLine: cueLines(lrc.lines) })
				}
			]
		}
	})
}

/** OpenSubsonic cueLine: each word with its inclusive UTF-8 byte range in the line. */
export function cueLines(lines: Line[]) {
	return lines.flatMap((l, index) => {
		if (!l.words) return []
		let from = 0
		const cue = l.words.map((w) => {
			const at = l.text.indexOf(w.text, from)
			from = at + w.text.length
			const byteStart = Buffer.byteLength(l.text.slice(0, at))
			return { start: w.startMs, end: w.endMs, value: w.text, byteStart, byteEnd: byteStart + Buffer.byteLength(w.text) - 1 }
		})
		return [{ index, start: l.startTimeMs, end: l.endTimeMs, value: l.text, cue }]
	})
}

async function lyricsByName(req: Request, res: Response) {
	const artist = str(req, 'artist') ?? ''
	const title = str(req, 'title') ?? ''
	const hit = (await catalog.search(`${artist} ${title}`.trim(), { artists: 0, albums: 0, tracks: 1 }, undefined, false)).tracks[0]
	if (!hit) {
		send(req, res, { lyrics: {} })
		return
	}
	const lrc = await lyrics(hit)
	send(req, res, {
		lyrics: {
			artist: hit.artist,
			title: hit.title,
			_text: lrc.lines.map((l) => l.text).join('\n')
		}
	})
}
