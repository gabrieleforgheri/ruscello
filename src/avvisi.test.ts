import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addedMail, dueReminders, noticeDays, reminderMail, trialEnd } from './avvisi.ts'
import type { Account } from './db.ts'

const account = (over: Partial<Account> = {}): Account => ({
	id: 1, name: 'Deezer IT', arl_enc: '', enabled: 1, status: 'ok (premium)', country: 'IT', premium: 1, last_check: null,
	trial_start: '2026-09-25', trial_months: 1, added_by: 'Marco', added_email: 'marco@example.com', added_at: Date.UTC(2026, 8, 25, 10),
	...over
})

test('la prova finisce lo stesso giorno N mesi dopo, o a fine mese', () => {
	assert.equal(trialEnd('2026-09-25', 1), '2026-10-25')
	assert.equal(trialEnd('2026-11-15', 3), '2027-02-15')
	assert.equal(trialEnd('2027-01-31', 1), '2027-02-28')
	assert.equal(trialEnd('2028-01-31', 1), '2028-02-29')
	assert.equal(trialEnd('2026-08-31', 1), '2026-09-30')
})

test('i giorni di promemoria si leggono anche scritti male', () => {
	assert.deepEqual(noticeDays('3,1,0'), [3, 1, 0])
	assert.deepEqual(noticeDays(' 7 , 3,3'), [7, 3])
	assert.deepEqual(noticeDays(''), [])
})

test('un promemoria parte il giorno giusto, dall ora scelta, una volta', () => {
	const a = [account(), account({ id: 2, trial_start: null, trial_months: null })]
	const days = [3, 1, 0]
	const at = (day: string, hour: number, sent = new Set<string>()) =>
		dueReminders(a, sent, { day, hour }, days, 8).map((r) => `${r.account.id}:${r.days}`)
	assert.deepEqual(at('2026-10-22', 7), [], 'prima delle 8 niente')
	assert.deepEqual(at('2026-10-22', 8), ['1:3'])
	assert.deepEqual(at('2026-10-22', 15), ['1:3'], 'dopo un riavvio alle 15 parte lo stesso')
	assert.deepEqual(at('2026-10-22', 9, new Set(['1:prima-3'])), [], 'gia mandato')
	assert.deepEqual(at('2026-10-23', 9), [], 'giorno senza promemoria')
	assert.deepEqual(at('2026-10-24', 8), ['1:1'])
	assert.deepEqual(at('2026-10-25', 8), ['1:0'])
	assert.deepEqual(at('2026-10-26', 8), [], 'dopo la fine niente')
})

test('le mail dicono le date giuste', () => {
	const added = addedMail(account(), '2026-09-25')
	assert.match(added.subject, /25 ottobre/)
	assert.match(added.text, /domenica 25 ottobre 2026/)
	assert.match(added.text, /22 ottobre, 24 ottobre e 25 ottobre/)
	assert.match(added.text, /^Ciao Marco,/)
	assert.doesNotMatch(addedMail(account({ trial_start: null, trial_months: null }), '2026-09-25').text, /prova/)
	assert.match(reminderMail(account(), 1, '2026-10-25').subject, /finisce domani$/)
	assert.match(reminderMail(account(), 0, '2026-10-25').subject, /finisce oggi$/)
})

test('nell HTML il nome dell account e di chi l ha aggiunto sono solo testo', () => {
	const { html, text } = addedMail(account({ name: '<img src=x onerror=alert(1)>', added_by: 'A & "B"' }), '2026-09-25')
	assert.doesNotMatch(html, /<img src=x/)
	assert.match(html, /&#60;img src=x/)
	assert.match(html, /Ciao A &#38; &#34;B&#34;,/)
	assert.match(text, /<img src=x/, 'il testo semplice resta com e')
})
