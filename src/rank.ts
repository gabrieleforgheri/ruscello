/** Ranking della ricerca: mescola quanto il testo combacia con quanto l'item
 *  e' popolare, come fanno i servizi di streaming. Deezer restituisce gia' un
 *  ordine suo, ma unisce male query tipo "artista + titolo": qui riordiniamo. */

export function norm(s: string): string {
	return s
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

function tokens(s: string): string[] {
	return norm(s).split(' ').filter(Boolean)
}

/** 0..1: quanto `target` risponde a `query`. */
export function textScore(query: string, target: string): number {
	const q = norm(query)
	const t = norm(target)
	if (!q || !t) return 0
	if (q === t) return 1
	if (t.startsWith(q)) return 0.9 - Math.min(0.2, (t.length - q.length) / (t.length * 5))
	if (t.includes(q)) return 0.75
	const qt = tokens(q)
	const tt = new Set(tokens(t))
	const hit = qt.filter((tok) => tt.has(tok)).length
	if (hit === 0) return 0
	// copertura dei termini della query, penalizzata se il target e' molto piu' lungo
	return 0.65 * (hit / qt.length) * (1 - Math.min(0.3, (tt.size - hit) / 20))
}

/** `rank` di Deezer sta grosso modo tra 0 e 1e6, nb_fan degli artisti puo'
 *  arrivare a decine di milioni: log per schiacciare entrambi in 0..1. */
export function popularity(raw: number | undefined, ceiling = 1e6): number {
	if (!raw || raw <= 0) return 0
	return Math.min(1, Math.log10(1 + raw) / Math.log10(1 + ceiling))
}

export type Scorable = {
	title: string
	artist?: string
	popularity?: number
	popularityCeiling?: number
	exactBonus?: number
}

export function score(query: string, item: Scorable): number {
	const title = textScore(query, item.title)
	const combined = item.artist ? textScore(query, `${item.artist} ${item.title}`) : 0
	const artist = item.artist ? textScore(query, item.artist) : 0
	const text = Math.max(title, combined, artist * 0.85)
	const pop = popularity(item.popularity, item.popularityCeiling)
	return 0.7 * text + 0.3 * pop + (item.exactBonus ?? 0)
}

export function rank<T extends Scorable>(query: string, items: T[]): T[] {
	return items
		.map((item) => ({ item, s: score(query, item) }))
		.sort((a, b) => b.s - a.s)
		.map((x) => x.item)
}
