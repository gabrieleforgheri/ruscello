import nodemailer, { type Transporter } from 'nodemailer'
import {
	accountArl,
	clearNotice,
	getSetting,
	listAccounts,
	markNotice,
	noticesSent,
	param,
	updateAccountStatus,
	type Account
} from './db.ts'
import { checkArl } from './deezer.ts'
import { local } from './stats.ts'

/** Mail a chi ha aggiunto un account Deezer, in copia a `ownerEmail`:
 *  - subito, quando lo aggiunge (con la fine della prova, se e' una prova);
 *  - prima della fine della prova, i giorni di `trialNoticeDays` all'ora
 *    `trialNoticeHour` (fuso di Roma);
 *  - quando l'ARL smette di andare, o l'account non e' piu' premium.
 *  Ogni mail una volta sola: quelle mandate stanno in account_notices.
 *  Senza SMTP_HOST le mail si scrivono nel log e basta. */

/** Il pannello dove si aggiunge un ARL nuovo, per chi arriva dal sito. */
const PANNELLO = 'https://yrb4g.com/ruscello/'
const FIRMA = '\n\n--\nRuscello · yrb4g.com\nQuesta è una mail automatica, non rispondere.'

/* ---------- date ---------- */

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(day: string, n: number): string {
	const d = utc(day)
	d.setUTCDate(d.getUTCDate() + n)
	return iso(d)
}

/** Fine della prova: stesso giorno N mesi dopo, o l'ultimo del mese se quel
 *  giorno non c'e' (31 gennaio + 1 mese = 28 febbraio, non 3 marzo). */
export function trialEnd(start: string, months: number): string {
	const [y, m, d] = start.split('-').map(Number) as [number, number, number]
	const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
	return iso(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))))
}

/** Giorni di promemoria dall'impostazione: "3,1,0" → [3, 1, 0]. */
export const noticeDays = (value = getSetting('trialNoticeDays')) => [...new Set((value.match(/\d+/g) ?? []).map(Number))]

const long = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const short = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const and = new Intl.ListFormat('it', { type: 'conjunction' })
export const longDay = (day: string) => long.format(utc(day))
export const shortDay = (day: string) => short.format(utc(day))

/** I promemoria da mandare adesso. Solo nel giorno giusto e dall'ora scelta
 *  in poi: un riavvio alle 9 li manda lo stesso, un giorno intero di server
 *  spento li salta invece di farli arrivare in ritardo. Pura, per i test. */
export function dueReminders(accounts: Account[], sent: Set<string>, now: { day: string; hour: number }, days: number[], hour: number) {
	if (now.hour < hour) return []
	return accounts.flatMap((a) => {
		if (!a.trial_start || !a.trial_months) return []
		const end = trialEnd(a.trial_start, a.trial_months)
		return days
			.filter((d) => addDays(end, -d) === now.day && !sent.has(`${a.id}:prima-${d}`))
			.map((d) => ({ account: a, days: d, end }))
	})
}

/* ---------- testi ---------- */

export type Mail = { subject: string; text: string }

const hello = (a: Account) => (a.added_by ? `Ciao ${a.added_by},` : 'Ciao,')
const who = (a: Account) =>
	[a.added_by && `aggiunto da ${a.added_by}`, a.added_at && `il ${shortDay(local(a.added_at).day)}`].filter(Boolean).join(' ')
const DISDICI = '- se non vuoi pagare, disdici l\'abbonamento da deezer.com → Il mio account → Abbonamento;'

export function addedMail(a: Account, today: string): Mail {
	if (!a.trial_start || !a.trial_months)
		return {
			subject: `Account Deezer "${a.name}" aggiunto a Ruscello`,
			text: `${hello(a)}\n\nhai aggiunto l'account Deezer "${a.name}" a Ruscello. Grazie!${FIRMA}`
		}
	const end = trialEnd(a.trial_start, a.trial_months)
	const next = noticeDays()
		.map((d) => addDays(end, -d))
		.filter((day) => day >= today)
		.sort()
	const mesi = a.trial_months === 1 ? '1 mese' : `${a.trial_months} mesi`
	return {
		subject: `Account Deezer aggiunto a Ruscello: la prova finisce il ${shortDay(end)}`,
		text:
			`${hello(a)}\n\nhai aggiunto l'account Deezer "${a.name}" a Ruscello. Grazie!\n\n` +
			`La prova gratuita è iniziata il ${shortDay(a.trial_start)} e dura ${mesi}: finisce ${longDay(end)}.\n` +
			(next.length ? `Ti riscriviamo alle ${param('trialNoticeHour')}:00 di questi giorni: ${and.format(next.map(shortDay))}.\n` : '') +
			`\nPrima della fine:\n${DISDICI}\n` +
			`- quando la prova finisce l'account torna gratuito e Ruscello lo usa solo a qualità bassa: ` +
			`se puoi, aggiungi un ARL nuovo da ${PANNELLO}${FIRMA}`
	}
}

export function reminderMail(a: Account, days: number, end: string): Mail {
	const when = days === 0 ? 'oggi' : days === 1 ? 'domani' : `tra ${days} giorni`
	return {
		subject: `La prova Deezer di "${a.name}" finisce ${when}`,
		text:
			`${hello(a)}\n\nla prova gratuita dell'account Deezer "${a.name}" finisce ${when}, ${longDay(end)}.\n\n` +
			`${DISDICI}\n- poi Ruscello avrà bisogno di un altro account premium: aggiungi un ARL nuovo da ${PANNELLO}${FIRMA}`
	}
}

export function brokenMail(a: Account, error: string): Mail {
	return {
		subject: `L'account Deezer "${a.name}" non funziona più su Ruscello`,
		text:
			`Ruscello non riesce più ad accedere con l'account Deezer "${a.name}"${who(a) ? ` (${who(a)})` : ''}.\n` +
			`Errore: ${error}\n\n` +
			`Di solito vuol dire che il cookie ARL è scaduto o che si è usciti da Deezer su tutti i dispositivi. ` +
			`Se l'account è ancora attivo: accedi a deezer.com, copia il nuovo cookie "arl", aggiungilo da ${PANNELLO} ` +
			`ed elimina quello vecchio.${FIRMA}`
	}
}

export function freeMail(a: Account): Mail {
	return {
		subject: `L'account Deezer "${a.name}" non è più premium`,
		text:
			`L'account Deezer "${a.name}"${who(a) ? ` (${who(a)})` : ''} funziona ancora, ma è tornato gratuito: ` +
			`la prova è finita o l'abbonamento è stato disdetto. Da un account gratuito Ruscello ha solo l'MP3 a 128 kbps, ` +
			`niente 320 né FLAC.\n\nPer tornare all'alta qualità serve un altro account premium: ${PANNELLO}${FIRMA}`
	}
}

/* ---------- invio ---------- */

let transport: Transporter | undefined
function smtp(): Transporter | undefined {
	if (!process.env.SMTP_HOST) return undefined
	transport ??= nodemailer.createTransport({
		host: process.env.SMTP_HOST,
		port: Number(process.env.SMTP_PORT || 587),
		secure: process.env.SMTP_SECURE === 'true',
		auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
	})
	return transport
}

/** A chi l'ha aggiunto, in copia all'owner. Restituisce i destinatari; un
 *  errore SMTP lo lancia a chi chiama, che decide se dirlo o solo scriverlo. */
export async function send(a: Account, mail: Mail): Promise<string[]> {
	const owner = getSetting('ownerEmail').trim().toLowerCase()
	const person = a.added_email?.trim().toLowerCase() || ''
	const to = person || owner
	const cc = person && owner && owner !== person ? owner : undefined
	const all = [to, cc].filter(Boolean) as string[]
	if (!all.length) return []
	const t = smtp()
	if (!t) {
		console.log(`[avvisi] SMTP non configurato, mail non inviata a ${all.join(', ')}: ${mail.subject}\n${mail.text}\n`)
		return all
	}
	const from = process.env.SMTP_FROM || process.env.SMTP_USER
	await t.sendMail({ from: `Ruscello <${from}>`, to, cc, subject: mail.subject, text: mail.text })
	return all
}

/** Manda e segna, una volta sola per tipo. Un errore resta nel log e si riprova al giro dopo. */
async function once(a: Account, kind: string, mail: Mail, sent: Set<string>) {
	if (sent.has(`${a.id}:${kind}`)) return
	try {
		await send(a, mail)
		markNotice(a.id, kind)
		sent.add(`${a.id}:${kind}`)
	} catch (err) {
		console.error(`[avvisi] ${kind} per "${a.name}" non inviata: ${(err as Error).message}`)
	}
}

/* ---------- il giro di ogni ora ---------- */

// ponytail: fallimenti di fila contati in memoria (un riavvio li azzera);
// due di fila bastano contro i singhiozzi di rete.
const failures = new Map<number, number>()

async function health(a: Account, sent: Set<string>) {
	try {
		const info = await checkArl(accountArl(a))
		if (!info.valid) throw new Error('ARL non valido')
		failures.delete(a.id)
		updateAccountStatus(a.id, info.premium ? 'ok (premium)' : 'ok (free)', info.country ?? null, !!info.premium)
		clearNotice(a.id, 'guasto')
		sent.delete(`${a.id}:guasto`)
		// "era-premium" ricorda di averlo visto premium: cosi' la mail parte
		// quando smette di esserlo, non per un account free fin dall'inizio
		if (info.premium) {
			markNotice(a.id, 'era-premium')
			clearNotice(a.id, 'free')
			sent.delete(`${a.id}:free`)
		} else if (sent.has(`${a.id}:era-premium`)) {
			await once(a, 'free', freeMail(a), sent)
		}
	} catch (err) {
		const n = (failures.get(a.id) ?? 0) + 1
		failures.set(a.id, n)
		const message = (err as Error).message
		updateAccountStatus(a.id, `errore: ${message}`.slice(0, 200), a.country, false)
		if (n >= 2) await once(a, 'guasto', brokenMail(a, message), sent)
	}
}

export async function tick(now = Date.now()) {
	const accounts = listAccounts()
	const sent = noticesSent()
	for (const a of accounts) if (a.enabled) await health(a, sent)
	// anche gli account disabilitati: la prova si paga lo stesso
	for (const r of dueReminders(accounts, sent, local(now), noticeDays(), param('trialNoticeHour')))
		await once(r.account, `prima-${r.days}`, reminderMail(r.account, r.days, r.end), sent)
}

/** Un giro subito, poi allo scoccare di ogni ora: i promemoria delle 8
 *  arrivano alle 8 e non alle 8:47. */
export function startNotices() {
	const HOUR = 3_600_000
	const run = () => tick().catch((err) => console.error(`[avvisi] ${(err as Error).message}`))
	void run()
	setTimeout(() => {
		void run()
		setInterval(run, HOUR).unref()
	}, HOUR - (Date.now() % HOUR) + 5_000).unref()
}
