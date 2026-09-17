import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { send, sendError, SubsonicError } from './response.ts'
import { authenticate } from './auth.ts'
import { initSecrets } from '../secrets.ts'
import { createUser, initDb } from '../db.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function capture(query: Record<string, string>, body: object) {
	let out = ''
	const res = { type() { return res }, send(b: string) { out = b } }
	send({ query } as never, res as never, body)
	return out
}

test('scalari come attributi, oggetti e array come elementi', () => {
	const xml = capture({}, { searchResult3: { song: [{ id: 'tr-1', title: 'A & B' }, { id: 'tr-2' }] } })
	assert.match(xml, /<searchResult3><song id="tr-1" title="A &amp; B"\/><song id="tr-2"\/><\/searchResult3>/)
})

test('_text diventa contenuto testuale (serve a getLyrics)', () => {
	assert.match(capture({}, { lyrics: { title: 'Y', _text: 'riga' } }), /<lyrics title="Y">riga<\/lyrics>/)
})

test('json e jsonp restano avvolti in subsonic-response', () => {
	assert.equal(JSON.parse(capture({ f: 'json' }, {}))['subsonic-response'].status, 'ok')
	assert.match(capture({ f: 'jsonp', callback: 'cb' }, {}), /^cb\(\{.*\}\);$/)
})

test('gli errori riportano il codice Subsonic', () => {
	let out = ''
	const res = { type() { return res }, send(b: string) { out = b } }
	sendError({ query: { f: 'json' } } as never, res as never, new SubsonicError(70, 'niente'))
	assert.deepEqual(JSON.parse(out)['subsonic-response'].error, { code: 70, message: 'niente' })
})

test('autenticazione con token md5(password+salt) e con password in chiaro', () => {
	const dir = mkdtempSync(join(tmpdir(), 'ruscello-'))
	initSecrets(dir)
	initDb(dir)
	createUser('gab', 'segreta', true)
	const salt = 'c19b2d'
	const token = createHash('md5').update('segreta' + salt).digest('hex')

	assert.equal(authenticate({ query: { u: 'gab', t: token, s: salt } } as never).username, 'gab')
	assert.equal(authenticate({ query: { u: 'gab', p: 'segreta' } } as never).username, 'gab')
	assert.equal(
		authenticate({ query: { u: 'gab', p: 'enc:' + Buffer.from('segreta').toString('hex') } } as never).username,
		'gab'
	)
	assert.throws(() => authenticate({ query: { u: 'gab', t: 'sbagliato', s: salt } } as never), /password errati/)
	assert.throws(() => authenticate({ query: { u: 'ignoto', p: 'x' } } as never), /password errati/)
	assert.throws(() => authenticate({ query: { u: 'gab' } } as never), /Credenziali mancanti/)
})
