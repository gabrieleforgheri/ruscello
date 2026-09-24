import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'

/* Cosa sta fissato in cima alla libreria, come "Fissa playlist" di Spotify:
 * chiavi "liked", "playlist:<id>", "album:<id>", "artist:<id>". I brani che
 * ti piacciono partono fissati. Resta sul dispositivo. */
const KEY = 'yg-music:fissati'
const saved = (() => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? 'null') as string[] | null
	} catch {
		return null
	}
})()
export const pins = $state({ keys: saved ?? ['liked'] })

export const isPinned = (key: string) => pins.keys.includes(key)

export function togglePin(key: string) {
	const on = !isPinned(key)
	pins.keys = on ? [key, ...pins.keys] : pins.keys.filter((k) => k !== key)
	try {
		localStorage.setItem(KEY, JSON.stringify(pins.keys))
	} catch {}
	toast(on ? t('Fissato in cima alla libreria') : t('Non è più fissato'))
}
