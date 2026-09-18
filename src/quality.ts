/** Deezer offre nativamente tre formati, quindi la qualita' si onora
 *  chiedendogli quello giusto: nessuna ricodifica, nessun ffmpeg. */

export type Quality = 'flac' | 'mp3_320' | 'mp3_128'

export const QUALITIES: Quality[] = ['flac', 'mp3_320', 'mp3_128']
export const BITRATE: Record<Quality, number> = { flac: 1000, mp3_320: 320, mp3_128: 128 }
export const SUFFIX: Record<Quality, string> = { flac: 'flac', mp3_320: 'mp3', mp3_128: 'mp3' }

export const isQuality = (value: string): value is Quality => (QUALITIES as string[]).includes(value)

/** Traduce la richiesta del client (`format` e `maxBitRate` di Subsonic) nel
 *  formato Deezer piu' vicino. `fallback` e' la qualita' predefinita del
 *  server, usata quando il client non chiede niente. */
export function requestedQuality(
	format: string | undefined,
	maxBitRate: number | undefined,
	fallback: Quality
): Quality {
	const asked = (format ?? '').trim().toLowerCase()
	// "raw" nel protocollo vuol dire: nessuna conversione, dammi l'originale
	if (asked === 'raw') return 'flac'

	let wanted: Quality = asked === 'flac' ? 'flac' : asked === 'mp3' ? 'mp3_320' : fallback

	// maxBitRate e' un tetto, non una richiesta: 0 significa nessun limite
	if (maxBitRate && maxBitRate > 0) {
		const ceiling: Quality = maxBitRate >= 1000 ? 'flac' : maxBitRate >= 320 ? 'mp3_320' : 'mp3_128'
		if (BITRATE[wanted] > BITRATE[ceiling]) wanted = ceiling
	}
	return wanted
}
