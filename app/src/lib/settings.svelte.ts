import type { Loudness } from './normalize.ts'
/* Le impostazioni dell'app, in questo telefono (localStorage). */
export type Quality = 'auto' | 'normal' | 'high' | 'lossless'

const KEY = 'yg-music:impostazioni'
const saved = (() => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}')
	} catch {
		return {}
	}
})()

export const settings = $state<{ wifi: Quality; cell: Quality; download: Quality; canvasWifi: boolean; canvasCell: boolean; aheadWifi: number; aheadCell: number; autoplay: boolean; crossfade: number; normalize: boolean; loudness: Loudness; cellDownload: boolean }>({
	wifi: saved.wifi ?? 'high',
	cell: saved.cell ?? 'normal',
	download: saved.download ?? 'high',
	// il Canvas nel player (NowPlaying.svelte), qualche MB a brano: col Wi-Fi e coi dati mobili
	canvasWifi: saved.canvasWifi ?? saved.canvas ?? true,
	canvasCell: saved.canvasCell ?? saved.canvas ?? true,
	// the next songs of the queue kept on the phone (prefetch.ts), 0-3: no wait between songs
	aheadWifi: saved.aheadWifi ?? 1,
	aheadCell: saved.aheadCell ?? 1,
	// when the queue runs out, similar songs (lib/autoplay.svelte.ts), on like Spotify
	autoplay: saved.autoplay ?? true,
	// seconds the end of a song and the start of the next overlap, 0 = off, like Spotify (lib/player crossfade)
	crossfade: saved.crossfade ?? 0,
	// like Spotify: on, Normal (lib/normalize.ts)
	normalize: saved.normalize ?? true,
	loudness: saved.loudness ?? 'normal',
	// like Spotify: downloads wait for Wi-Fi unless this is on (lib/offline.svelte.ts)
	cellDownload: saved.cellDownload ?? false
})

export function saveSettings() {
	try {
		localStorage.setItem(KEY, JSON.stringify(settings))
	} catch {}
}

/** Come Ruscello legge la qualita' (src/quality.ts): format=raw e' il file
 *  originale (FLAC), maxBitRate un tetto; niente = la predefinita del server. */
export function qualityParams(q: Quality): { format?: string; maxBitRate?: number } {
	if (q === 'lossless') return { format: 'raw' }
	if (q === 'high') return { format: 'mp3', maxBitRate: 320 }
	if (q === 'normal') return { maxBitRate: 128 }
	return {}
}

/** Wi-Fi o dati mobili. Android lo dice (navigator.connection); iPhone no,
 *  e allora vale la qualita' dei dati mobili, che non consuma a sorpresa. */
export function onWifi(): boolean | undefined {
	const type = (navigator as Navigator & { connection?: { type?: string } }).connection?.type
	return type === undefined ? undefined : type === 'wifi' || type === 'ethernet'
}

export const streamQuality = (): Quality => (onWifi() ? settings.wifi : settings.cell)

/** Se caricare il Canvas adesso: come la qualita', senza sapere se e' Wi-Fi
 *  (iPhone) vale l'impostazione dei dati mobili. */
export const canvasAllowed = () => (onWifi() ? settings.canvasWifi : settings.canvasCell)

/** How many upcoming songs to keep on the phone now: as for quality, without
 *  knowing whether it is Wi-Fi (iPhone) the mobile data setting applies. */
export const aheadCount = () => (onWifi() ? settings.aheadWifi : settings.aheadCell)

/** Downloads may run now: on Wi-Fi, or on mobile data if allowed. A phone that does not say
 *  (iPhone) counts as Wi-Fi here, or it would never download (owner, 07/10/2026). */
export const mayDownload = () => settings.cellDownload || onWifi() !== false
