import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Request } from 'express'
import { initSecrets } from '../secrets.ts'
import {
	createAppPassword,
	createUser,
	deleteAppPassword,
	initDb,
	listAppPasswords
} from '../db.ts'
import { authenticate } from './auth.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-auth-'))
process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initSecrets(dir)
initDb(dir)

const utente = createUser('prova', 'la-password-del-conto', false)
const richiesta = (q: Record<string, string>) => ({ query: q }) as unknown as Request
const token = (password: string, salt: string) =>
	createHash('md5').update(password + salt).digest('hex')

test('senza credenziali non si entra, nemmeno con la password del conto', () => {
	// E' il punto del cambio: la password dell'utente vale per /admin, non per
	// i client. Chi non ha ancora generato una credenziale non passa.
	assert.equal(listAppPasswords(utente.id).length, 0)
	assert.throws(() => authenticate(richiesta({ u: 'prova', p: 'la-password-del-conto' })))
})

test('una app password entra in tutte e tre le forme del protocollo', () => {
	const { password } = createAppPassword(utente.id, 'telefono')
	const salt = 'c19b2d'
	assert.equal(authenticate(richiesta({ u: 'prova', t: token(password, salt), s: salt })).id, utente.id)
	assert.equal(authenticate(richiesta({ u: 'prova', p: password })).id, utente.id)
	const hex = 'enc:' + Buffer.from(password, 'utf8').toString('hex')
	assert.equal(authenticate(richiesta({ u: 'prova', p: hex })).id, utente.id)
})

test('ogni dispositivo ha la sua, e revocarne una non tocca le altre', () => {
	const telefono = createAppPassword(utente.id, 'telefono 2')
	const portatile = createAppPassword(utente.id, 'portatile')

	assert.ok(deleteAppPassword(telefono.id, utente.id))
	assert.throws(() => authenticate(richiesta({ u: 'prova', p: telefono.password })))
	assert.equal(authenticate(richiesta({ u: 'prova', p: portatile.password })).id, utente.id)

	// Revocare la credenziale di un altro utente non deve riuscire: l'id da
	// solo non basta, conta anche di chi e'.
	const altro = createUser('altro', 'x', false)
	const suo = createAppPassword(altro.id, 'suo')
	assert.equal(deleteAppPassword(suo.id, utente.id), false)
	assert.equal(authenticate(richiesta({ u: 'altro', p: suo.password })).id, altro.id)
})

test("l'ultimo uso si aggiorna, ed e' il solo modo di sapere quale dispositivo e' vivo", () => {
	const { id, password } = createAppPassword(utente.id, 'tablet')
	const prima = listAppPasswords(utente.id).find((c) => c.id === id)!
	assert.equal(prima.last_used_at, null)
	authenticate(richiesta({ u: 'prova', p: password }))
	const dopo = listAppPasswords(utente.id).find((c) => c.id === id)!
	assert.ok(dopo.last_used_at && dopo.last_used_at > 0)
})

test('una password sbagliata resta sbagliata anche se e\' di un altro utente', () => {
	const mia = createAppPassword(utente.id, 'mia')
	assert.throws(() => authenticate(richiesta({ u: 'altro', p: mia.password })))
	assert.throws(() => authenticate(richiesta({ u: 'nessuno', p: mia.password })))
	assert.throws(() => authenticate(richiesta({ u: 'prova' })))
})
