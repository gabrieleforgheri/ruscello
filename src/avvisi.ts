import nodemailer, { type Transporter } from 'nodemailer'
import { fileURLToPath } from 'node:url'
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
/** Il logo di yG (quello di authentik), dentro la mail e non da un indirizzo:
 *  molti client non caricano le immagini da fuori. */
const LOGO = fileURLToPath(new URL('../brand/yg-mail.png', import.meta.url))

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

/** Una mail e' una fila di blocchi: da questi escono sia il testo semplice
 *  sia l'HTML con la grafica di yG, cosi' le due versioni dicono le stesse cose. */
type Block =
	| { p: string }
	| { fact: { label: string; value: string; note?: string; code?: boolean } }
	| { list: string[]; title?: string }
	| { button: { label: string; href: string } }

type Draft = { subject: string; title: string; hello?: string; blocks: Block[] }
export type Mail = { subject: string; text: string; html: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// i colori del tema scuro di yG (public/stile.css), il logo di authentik
const C = { sfondo: '#0f1115', superficie: '#171a21', bordo: '#262b35', testo: '#e7e9ee', tenue: '#9aa3b2', accento: '#2f6fed', suAccento: '#f5f8ff' }
const SANS = 'system-ui,-apple-system,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif'
const TITOLI = `'Bricolage Grotesque',${SANS}`
export const LOGO_CID = 'yg-logo@yrb4g.com'

function text(d: Draft): string {
	const parts = d.blocks.map((b) =>
		'p' in b ? b.p
		: 'fact' in b ? `${b.fact.label}: ${b.fact.value}${b.fact.note ? `\n${b.fact.note}` : ''}`
		: 'list' in b ? `${b.title ? `${b.title}\n` : ''}${b.list.map((x) => `- ${x}`).join('\n')}`
		: `${b.button.label}: ${b.button.href}`
	)
	return `${[d.hello, ...parts].filter(Boolean).join('\n\n')}\n\n--\nRuscello · yrb4g.com\nQuesta è una mail automatica, non rispondere.`
}

function html(d: Draft): string {
	const p = (s: string, extra = '') => `<p style="margin:0 0 16px;font:16px/1.55 ${SANS};color:${C.testo}${extra}">${s}</p>`
	const blocks = d.blocks.map((b) => {
		if ('p' in b) return p(esc(b.p))
		if ('fact' in b)
			return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:${C.sfondo};border:1px solid ${C.bordo};border-radius:10px"><tr><td style="padding:16px 18px">
<div style="font:600 12px/1.4 ${SANS};letter-spacing:.06em;text-transform:uppercase;color:${C.tenue}">${esc(b.fact.label)}</div>
<div style="margin-top:4px;${b.fact.code ? `font:15px/1.45 ui-monospace,Menlo,Consolas,monospace` : `font:700 21px/1.3 ${TITOLI}`};color:${C.testo}">${esc(b.fact.value)}</div>
${b.fact.note ? `<div style="margin-top:4px;font:14px/1.45 ${SANS};color:${C.tenue}">${esc(b.fact.note)}</div>` : ''}
</td></tr></table>`
		if ('list' in b)
			return `${b.title ? p(esc(b.title), ';margin-bottom:8px') : ''}<ul style="margin:0 0 20px;padding-left:20px;color:${C.testo}">${b.list
				.map((x) => `<li style="margin:0 0 8px;font:16px/1.55 ${SANS};color:${C.testo}">${esc(x)}</li>`)
				.join('')}</ul>`
		return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px"><tr><td style="border-radius:10px;background:${C.accento}">
<a href="${esc(b.button.href)}" style="display:inline-block;padding:12px 22px;font:600 15px/1.2 ${SANS};color:${C.suAccento};text-decoration:none;border-radius:10px">${esc(b.button.label)}</a></td></tr></table>`
	})
	const preheader = d.blocks.find((b): b is { p: string } => 'p' in b)?.p ?? ''
	return `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(d.subject)}</title>
<style>@font-face{font-family:"Bricolage Grotesque";src:url(https://yrb4g.com/fonti/bricolage-grotesque.woff2) format("woff2");font-weight:600 800}</style>
</head><body style="margin:0;padding:0;background:${C.sfondo}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.sfondo}" style="background:${C.sfondo}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 2px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle"><img src="cid:${LOGO_CID}" width="40" height="40" alt="yG" style="display:block;border:0;border-radius:10px"></td>
<td style="vertical-align:middle;padding-left:12px;font:700 20px/1 ${TITOLI};color:${C.testo}">yG<span style="font-weight:400;color:${C.tenue};margin-left:6px">Ruscello</span></td>
</tr></table></td></tr>
<tr><td style="background:${C.superficie};border:1px solid ${C.bordo};border-radius:10px;padding:28px 26px">
<h1 style="margin:0 0 18px;font:700 25px/1.25 ${TITOLI};color:${C.testo}">${esc(d.title)}</h1>
${d.hello ? p(esc(d.hello)) : ''}${blocks.join('\n')}
</td></tr>
<tr><td style="padding:20px 2px 0;font:13px/1.55 ${SANS};color:${C.tenue}">Ruscello · <a href="https://yrb4g.com" style="color:${C.tenue}">yrb4g.com</a><br>Questa è una mail automatica, non rispondere.</td></tr>
</table></td></tr></table></body></html>`
}

const mail = (d: Draft): Mail => ({ subject: d.subject, text: text(d), html: html(d) })

const hello = (a: Account) => (a.added_by ? `Ciao ${a.added_by},` : 'Ciao,')
const who = (a: Account) =>
	[a.added_by && `aggiunto da ${a.added_by}`, a.added_at && `il ${shortDay(local(a.added_at).day)}`].filter(Boolean).join(' ')
const DISDICI = 'se non vuoi pagare, disdici l\'abbonamento da deezer.com → Il mio account → Abbonamento;'
const PULSANTE = { label: 'Aggiungi un ARL nuovo', href: PANNELLO }

export function addedMail(a: Account, today: string): Mail {
	if (!a.trial_start || !a.trial_months)
		return mail({
			subject: `Account Deezer "${a.name}" aggiunto a Ruscello`,
			title: 'Account aggiunto',
			hello: hello(a),
			blocks: [{ p: `hai aggiunto l'account Deezer "${a.name}" a Ruscello. Grazie!` }]
		})
	const end = trialEnd(a.trial_start, a.trial_months)
	const next = noticeDays()
		.map((d) => addDays(end, -d))
		.filter((day) => day >= today)
		.sort()
	const mesi = a.trial_months === 1 ? '1 mese' : `${a.trial_months} mesi`
	return mail({
		subject: `Account Deezer aggiunto a Ruscello: la prova finisce il ${shortDay(end)}`,
		title: `La prova finisce il ${shortDay(end)}`,
		hello: hello(a),
		blocks: [
			{ p: `hai aggiunto l'account Deezer "${a.name}" a Ruscello. Grazie!` },
			{ fact: { label: 'Fine della prova', value: longDay(end), note: `Iniziata il ${shortDay(a.trial_start)}, dura ${mesi}` } },
			...(next.length ? [{ p: `Ti riscriviamo alle ${param('trialNoticeHour')}:00 di questi giorni: ${and.format(next.map(shortDay))}.` }] : []),
			{
				title: 'Prima della fine:',
				list: [DISDICI, 'quando la prova finisce l\'account torna gratuito e Ruscello lo usa solo a qualità bassa: se puoi, aggiungi un ARL nuovo.']
			},
			{ button: { label: 'Apri il pannello di Ruscello', href: PANNELLO } }
		]
	})
}

export function reminderMail(a: Account, days: number, end: string): Mail {
	const when = days === 0 ? 'oggi' : days === 1 ? 'domani' : `tra ${days} giorni`
	return mail({
		subject: `La prova Deezer di "${a.name}" finisce ${when}`,
		title: `La prova finisce ${when}`,
		hello: hello(a),
		blocks: [
			{ p: `la prova gratuita dell'account Deezer "${a.name}" finisce ${when}, ${longDay(end)}.` },
			{ fact: { label: 'Fine della prova', value: longDay(end), note: `Account "${a.name}"` } },
			{ list: [DISDICI, 'poi Ruscello avrà bisogno di un altro account premium: aggiungi un ARL nuovo.'] },
			{ button: PULSANTE }
		]
	})
}

export function brokenMail(a: Account, error: string): Mail {
	return mail({
		subject: `L'account Deezer "${a.name}" non funziona più su Ruscello`,
		title: 'Un account Deezer non funziona più',
		blocks: [
			{ p: `Ruscello non riesce più ad accedere con l'account Deezer "${a.name}"${who(a) ? ` (${who(a)})` : ''}.` },
			{ fact: { label: 'Errore', value: error, code: true } },
			{
				p:
					'Di solito vuol dire che il cookie ARL è scaduto o che si è usciti da Deezer su tutti i dispositivi. ' +
					'Se l\'account è ancora attivo: accedi a deezer.com, copia il nuovo cookie "arl", aggiungilo dal pannello ed elimina quello vecchio.'
			},
			{ button: PULSANTE }
		]
	})
}

export function freeMail(a: Account): Mail {
	return mail({
		subject: `L'account Deezer "${a.name}" non è più premium`,
		title: 'Un account Deezer non è più premium',
		blocks: [
			{
				p:
					`L'account Deezer "${a.name}"${who(a) ? ` (${who(a)})` : ''} funziona ancora, ma è tornato gratuito: ` +
					'la prova è finita o l\'abbonamento è stato disdetto.'
			},
			{ fact: { label: 'Qualità disponibile', value: 'MP3 128 kbps', note: 'Niente 320 né FLAC da un account gratuito' } },
			{ p: 'Per tornare all\'alta qualità serve un altro account premium.' },
			{ button: PULSANTE }
		]
	})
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
	await t.sendMail({
		from: `Ruscello <${from}>`,
		to,
		cc,
		subject: mail.subject,
		text: mail.text,
		html: mail.html,
		attachments: [{ filename: 'yg.png', path: LOGO, cid: LOGO_CID, contentDisposition: 'inline' }]
	})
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
