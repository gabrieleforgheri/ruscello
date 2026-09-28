import { artistInfo, getArtist, type Artist } from './subsonic.ts'

/* The artist of the playing track with photo and biography, for the desktop
 * "now playing" panel and the full-window view. Asked once per artist. */
export type ArtistCard = Artist & { photo?: string; bio?: string }
const cache = new Map<string, Promise<ArtistCard | undefined>>()

export function artistCard(id: string): Promise<ArtistCard | undefined> {
	if (!cache.has(id))
		cache.set(
			id,
			getArtist(id)
				.then(async (a) => {
					const info = await artistInfo(id).catch(() => undefined)
					// la biografia di Last.fm arriva con un link in fondo: basta il testo
					const bio = info?.biography?.replace(/<a [^>]*>.*?<\/a>\.?/g, '').replace(/<[^>]+>/g, '').trim()
					return { ...a, photo: info?.largeImageUrl ?? a.artistImageUrl, bio }
				})
				.catch(() => {
					cache.delete(id)
					return undefined
				})
		)
	return cache.get(id)!
}
