import * as catalog from './catalog.ts'
import * as library from './library.ts'
import * as E from './subsonic/entities.ts'

/* La Home di yG Music (/app/api/home): quello che Subsonic non sa dire.
 *
 * - "Ascoltati di recente" e "Torna ad ascoltare" dagli ascolti veri, sommati
 *   per album. getAlbumList2 non basta: con la libreria vuota risponde con le
 *   classifiche (per non lasciare vuoti gli altri client), e un utente nuovo si
 *   trovava le classifiche col titolo "Ascoltati di recente", tre volte.
 * - I consigli partono da pochi artisti "seme": quelli che l'app ha appena
 *   suonato (li manda lei, perche' un ascolto conta per il server solo dopo
 *   meta' brano), poi gli ascolti e i preferiti. Per ognuno gli artisti simili
 *   (Deezer "related") e, dei simili, l'album del brano piu' ascoltato.
 * - Le classifiche sempre, in fondo: per chi e' appena arrivato sono la Home.
 * Deezer puo' non rispondere: ogni parte che lo chiama ricade su vuoto. */

type Pick = { id: string; name: string; artist: string; artistId: string; coverArt: string }

const SEEDS = 3
const PER_SEED = 4

const safe = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback)
const unique = <T>(items: T[]) => [...new Set(items)]

/** Gli artisti da cui partire, in ordine: prima quelli mandati dall'app. */
export function seedArtists(userId: number, fromApp: string[]): string[] {
	const byArtist = [...library.playStatsBy(userId, 'artistId')].sort((a, b) => b[1].last - a[1].last).map(([id]) => id)
	const starred = [...library.starredIds(userId)].sort((a, b) => b[1] - a[1]).map(([id]) => id)
	const starredArtists = starred.flatMap((id) => {
		if (id.startsWith('ar-')) return [id]
		const e = catalog.cached<catalog.CTrack | catalog.CAlbum>(id, true)
		return e?.artistId ? [e.artistId] : []
	})
	return unique([...fromApp.filter((id) => id.startsWith('ar-')), ...byArtist, ...starredArtists]).slice(0, SEEDS)
}

export async function home(userId: number, fromApp: string[]) {
	const ctx = E.makeCtx(userId)
	const byAlbum = library.playStatsBy(userId, 'albumId')
	const played = library.load<catalog.CAlbum>([...byAlbum.keys()])
	const stat = (a: catalog.CAlbum) => byAlbum.get(a.id)!
	const recent = played.toSorted((a, b) => stat(b).last - stat(a).last).slice(0, 12)
	const frequent = played.filter((a) => stat(a).count >= 2).toSorted((a, b) => stat(b).count - stat(a).count).slice(0, 12)

	const seeds = seedArtists(userId, fromApp)
	const because = await Promise.all(
		seeds.map(async (id) => {
			const [found, similar] = await Promise.all([safe(catalog.getArtist(id), undefined), safe(catalog.getSimilarArtists(id, 12), [])])
			return { artist: { id, name: found?.artist.name ?? '' }, artists: similar.filter((a) => !seeds.includes(a.id)) }
		})
	)
	// dei simili di ogni seme i primi PER_SEED, alternati: un seme solo non riempie la fila
	const suggested = unique(
		Array.from({ length: PER_SEED }, (_, i) => because.map((b) => b.artists[i]?.id)).flat().filter((id): id is string => !!id)
	)
	const known = new Set(played.map((a) => a.id))
	const forYou: Pick[] = []
	for (const tracks of await Promise.all(suggested.map((id) => safe(catalog.getArtistTop(id, 3), [])))) {
		const t = tracks.find((x) => x.albumId && !known.has(x.albumId))
		if (!t) continue
		known.add(t.albumId)
		forYou.push({ id: t.albumId, name: t.album, artist: t.artist, artistId: t.artistId, coverArt: t.albumId })
	}
	const charts = (await safe(catalog.charts(), { albums: [], tracks: [] })).albums.slice(0, 12)

	return {
		recent: recent.map((a) => E.album(a, ctx)),
		frequent: frequent.map((a) => E.album(a, ctx)),
		forYou,
		because: because.filter((b) => b.artist.name && b.artists.length).map((b) => ({ artist: b.artist, artists: b.artists.slice(0, 12).map((a) => E.artist(a, ctx)) })),
		charts: charts.map((a) => E.album(a, ctx))
	}
}
