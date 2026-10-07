import en from './en.json'

/* Italiano e inglese, secondo la lingua del telefono. Come in Navify il testo
 * italiano e' la chiave, e le traduzioni stanno in en.json (quelle di Navify
 * piu' le nostre). I segnaposto sono {0}, {1}...; i plurali sono due chiavi
 * ("1 brano" / "{0} brani"), scelte da tn(). One Italian word with two English ones takes a
 * context after "|", dropped in Italian: 'Annulla' is Cancel, 'Annulla|undo' is Undo. */

export const lang = navigator.language?.toLowerCase().startsWith('it') ? 'it' : 'en'
document.documentElement.lang = lang

const dict: Record<string, string> = lang === 'en' ? en : {}

export function t(key: string, ...args: (string | number)[]): string {
	return (dict[key] ?? key.split('|')[0]!).replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)] ?? ''))
}

export const tn = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, n))
