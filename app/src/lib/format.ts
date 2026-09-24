import { t } from './i18n.ts'

/** 3:07 */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds))
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "1 h 12 min" / "38 min", come in fondo a un album su Spotify. */
export function totalDuration(seconds: number): string {
	const h = Math.floor(seconds / 3600)
	const m = Math.floor((seconds % 3600) / 60)
	if (h) return m ? t('{0} h {1} min', h, m) : t('{0} h', h)
	return t('{0} min', Math.max(1, m))
}
