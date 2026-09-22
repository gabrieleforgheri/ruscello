import { param } from './db.ts'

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

/** Riduzione fonetica: "phonk" e "fonk", "thazup" e "thasup" si scrivono in
 *  modo diverso ma sono la stessa parola detta a voce. Serve solo a
 *  confrontare due stringhe: non e' mai una chiave e non si mostra mai. */
export function fold(s: string): string {
	return norm(s)
		// leet: "scuol4", "s!r!", "blun7" sono scritti cosi' apposta, e chi cerca
		// scrive le lettere. La punteggiatura l'ha gia' tolta `norm`.
		.replace(/4/g, 'a')
		.replace(/0/g, 'o')
		.replace(/1/g, 'i')
		.replace(/3/g, 'e')
		.replace(/5/g, 's')
		.replace(/7/g, 't')
		.replace(/ph/g, 'f')
		.replace(/ck|q/g, 'k')
		.replace(/z/g, 's')
		.replace(/y/g, 'i')
		.replace(/h/g, '')
		.replace(/(.)\1+/g, '$1') // doppie: "bella" e "bela"
}

/** Distanza di Damerau-Levenshtein (include lo scambio di due lettere vicine,
 *  che e' il refuso piu' comune di chi digita in fretta). */
export function editDistance(a: string, b: string): number {
	if (a === b) return 0
	const m = a.length
	const n = b.length
	if (!m || !n) return m || n
	let beforePrev: number[] = []
	let prev = Array.from({ length: n + 1 }, (_, j) => j)
	let row: number[] = []
	for (let i = 1; i <= m; i++) {
		row = [i]
		for (let j = 1; j <= n; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1
			let best = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost)
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
				best = Math.min(best, beforePrev[j - 2]! + cost)
			row[j] = best
		}
		beforePrev = prev
		prev = row
	}
	return prev[n]!
}

/** Sotto questa somiglianza sono due parole diverse, non una sbagliata. */

function ratio(a: string, b: string): number {
	const len = Math.max(a.length, b.length)
	if (!len) return 0
	// parole corte: un refuso su tre lettere cambia la parola ("sun" e "son")
	if (len < 4) return a === b ? 1 : 0
	const sim = 1 - editDistance(a, b) / len
	return sim >= param('sameWord') ? sim : 0
}

/** 0..1: quanto due parole sono la stessa parola, refusi compresi. */
export function similar(a: string, b: string): number {
	if (a === b) return 1
	const fa = fold(a)
	const fb = fold(b)
	// scritta diversa ma stesso suono: quasi quanto un'uguaglianza, non di piu',
	// cosi' la grafia esatta vince sempre su quella orecchiata
	if (fa === fb) return 0.95
	return Math.max(ratio(a, b), ratio(fa, fb) * 0.95)
}

/** Quanto resta a un target fatto tutto di parole che la query non dice: e' un
 *  freno, non un veto, perche' un titolo lungo puo' essere la risposta giusta. */

/** 0..1: quanto `target` risponde a `query`. */
export function textScore(query: string, target: string): number {
	const q = norm(query)
	const t = norm(target)
	if (!q || !t) return 0
	if (q === t) return 1
	if (fold(q) === fold(t)) return 0.95
	// Spazi e trattini sono arbitrari: "lo-fi", "lo fi" e "lofi" sono la stessa
	// parola, ma spezzata in "lo" e "fi" non si aggancia piu' a niente (due
	// lettere non ammettono refusi). Confrontiamo anche le forme senza spazi,
	// un gradino sotto, cosi' la scrittura esatta resta avanti.
	const sq = fold(q).replace(/ /g, '')
	const st = fold(t).replace(/ /g, '')
	if (sq && sq === st) return 0.95
	// Il target e' la query piu' una coda: quanto conta la coda. "Mille" dentro
	// "Mille fois" e' meta' del titolo, "dark side of the moon" dentro "The Dark
	// Side of the Moon" e' quasi tutto. Prima la penale era quasi la stessa nei
	// due casi, e "Mille fois" di M. Pokora batteva "MILLE" di Fedez. Vale solo
	// per la coda in fondo: la query in mezzo a un nome lungo e' un'altra cosa
	// (una playlist "Rap Francais 90-2000 (NTM, IAM, 113, Fonky Family)" parla
	// davvero di fonky), e li' basta il punteggio piu' basso di partenza.
	const tail = (part: number, whole: number) => param('extraWordsFloor') + (1 - param('extraWordsFloor')) * (part / whole)
	let best = t.startsWith(q) ? 0.9 * tail(q.length, t.length) : t.includes(q) ? 0.75 : 0
	// sotto le 4 lettere un frammento e' dentro qualunque cosa ("zzz" si riduce
	// a "s", e "potato salad" contiene una s)
	if (sq.length >= 4 && st) {
		if (st.startsWith(sq)) best = Math.max(best, 0.88 * tail(sq.length, st.length))
		else if (st.includes(sq)) best = Math.max(best, 0.73)
	}
	const qt = tokens(q)
	const tt = tokens(t)
	if (qt.length && tt.length) {
		// ogni parola della query si cerca la parola piu' somigliante nel target
		const coverage = qt.reduce((sum, w) => sum + Math.max(0, ...tt.map((x) => similar(w, x))), 0) / qt.length
		// e le parole del target che la query non dice tolgono qualcosa, in
		// proporzione: una su sei ("The Dark Side of the Moon" per "dark side of
		// the moon") non cambia niente, una su due si'. Prima era una penale
		// fissa e minima, e "Mille fois" valeva quasi quanto "MILLE".
		const precision = tt.filter((x) => qt.some((w) => similar(w, x) > 0)).length / tt.length
		// 0,9 e non 0,7: una parola sola sbagliata di una lettera ("radiohed" per
		// "Radiohead") e' quasi un'uguaglianza, e con il tetto basso perdeva
		// contro un brano-esca intitolato esattamente come il refuso.
		best = Math.max(best, 0.9 * coverage * (param('extraWordsFloor') + (1 - param('extraWordsFloor')) * precision))
	}
	return best
}

/** Il titolo senza l'etichetta di versione: "Pensare Male (Live @ San Siro)",
 *  "Pensare Male (An Intimate Performance)" e "Pensare Male" sono la stessa
 *  canzone, e in un elenco di risultati ne basta una (la piu' ascoltata).
 *  Il titolo mostrato resta pero' quello intero: senza, una versione natalizia
 *  dal vivo si presentava come l'originale. */
export function baseTitle(title: string): string {
	return norm(title.replace(/[([].*$/, '')) || norm(title)
}

/** Un'incisione che si presenta come un'altra: karaoke, basi, tributi, versioni
 *  "nello stile di". L'indice di Deezer ne e' pieno e portano il titolo esatto
 *  dell'originale, quindi sul testo pareggiano sempre; il `rank` non le
 *  distingue (un karaoke di un tormentone e' molto ascoltato). Contano meno,
 *  a meno che non sia proprio quello che si cerca. */
const IMITATION =
	/\b(karaoke|origin(?:al|ally) performed|in the style of|made (?:famous|popular) by|tribute|backing track|instrumental|cover version|8[ -]?bit)\b/

export function imitation(text: string): boolean {
	return IMITATION.test(text.toLowerCase())
}

/** Quota di parole della query che un risultato deve ritrovare per contare. */

/** Quanto un risultato "spiega" la query: la quota di parole cercate che
 *  ritrova, refusi ammessi, nei suoi campi (titolo, artista, album). Deezer,
 *  quando non trova tutte le parole, risponde con cio' che ne contiene una
 *  sola: cercando "scuola thasup" arrivavano la Schola Discantus, Schoolboy Q e
 *  "Scatola Nera", che riempivano la sezione album e spingevano giu' le
 *  canzoni. */
export function coverage(query: string, target: string): number {
	// aggancio forte sulla stringa intera: copre anche "lo-fi" / "lofi"
	if (textScore(query, target) >= 0.7) return 1
	const qt = tokens(query)
	const tt = tokens(target)
	if (!qt.length || !tt.length) return 0
	return qt.filter((w) => tt.some((x) => looselySame(w, x))).length / qt.length
}

export const explains = (query: string, target: string) => coverage(query, target) >= param('minCoverage')

/** Piu' larga di `similar`: qui non si ordina, si decide solo se una parola e'
 *  presente. "dephe" per "depeche" vale 0,71 e `similar` la scarta. Non oltre
 *  0,7 pero': "Thau" per "thasup" vale 0,67 e faceva rientrare una messa
 *  di Pierre de la Rue cercando "scuola thasup". */
function looselySame(a: string, b: string): boolean {
	if (a === b) return true
	const len = Math.max(a.length, b.length)
	if (len < 4) return false
	const fa = fold(a)
	const fb = fold(b)
	return fa === fb || 1 - editDistance(a, b) / len >= 0.7 || 1 - editDistance(fa, fb) / Math.max(fa.length, fb.length) >= 0.7
}

/** Quando Deezer non ci da' nessun dato di popolarita' (album e playlist), il
 *  suo stesso ordine di risposta e' il segnale: il suo indice la popolarita' la
 *  conosce, e la usa per ordinare. Senza questo "The Dark Side of the Moon" dei
 *  Pink Floyd, primo in elenco, perdeva contro un omonimo esatto e sconosciuto. */
export const byDeezerOrder = (position: number) => 1 / (1 + position)

/** Da popolarita' grezza a 0..1.
 *  - `log` per i conteggi (nb_fan va da poche unita' a decine di milioni).
 *  - `linear` per il `rank` di Deezer, che e' gia' un indice 0..1e6:
 *    comprimerlo un'altra volta appiattisce proprio la fascia che distingue un
 *    successo da un brano di nicchia (309.000 e 949.000 diventano 0,92 e 1,00,
 *    ed e' cosi' che una canzone oscura intitolata "Metálica" batteva i
 *    Metallica). In lineare restano 0,31 e 0,95. */
export function popularity(raw: number | undefined, ceiling = 1e6, curve: 'log' | 'linear' = 'log'): number {
	if (!raw || raw <= 0) return 0
	if (curve === 'linear') return Math.min(1, raw / ceiling)
	return Math.min(1, Math.log10(1 + raw) / Math.log10(1 + ceiling))
}

export type Scorable = {
	title: string
	artist?: string
	popularity?: number
	popularityCeiling?: number
	popularityCurve?: 'log' | 'linear'
	/** 0..1: quanto la popolarita' dichiarata e' credibile. Serve per i brani,
	 *  dove il `rank` misura l'incisione e non chi la firma: una cover ignota
	 *  puo' avere rank piu' alto dell'originale. Assente = 1, nessun dubbio. */
	credibility?: number
	exactBonus?: number
}

/** Peso del testo quando la popolarita' e' misurabile. Chi non ha nessun dato
 *  di popolarita' (album e playlist: Deezer non ne restituisce) non va
 *  penalizzato per un segnale che non esiste, e usa `textScore` puro. */
export function score(query: string, item: Scorable): number {
	const title = textScore(query, item.title)
	const combined = item.artist ? textScore(query, `${item.artist} ${item.title}`) : 0
	const artist = item.artist ? textScore(query, item.artist) : 0
	const text = Math.max(title, combined, artist * param('artistMatchWeight'))
	const pop = popularity(item.popularity, item.popularityCeiling, item.popularityCurve) * (item.credibility ?? 1)
	return param('textWeight') * text + (1 - param('textWeight')) * pop + (item.exactBonus ?? 0)
}

export function rank<T extends Scorable>(query: string, items: T[]): T[] {
	return items
		.map((item) => ({ item, s: score(query, item) }))
		.sort((a, b) => b.s - a.s)
		.map((x) => x.item)
}
