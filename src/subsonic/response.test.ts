import { test } from 'node:test'
import assert from 'node:assert/strict'
import { send, sendError, SubsonicError } from './response.ts'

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
	// a callback that is not a name is not echoed: plain JSON
	assert.match(capture({ f: 'jsonp', callback: 'alert(1)//' }, {}), /^\{"subsonic-response"/)
	assert.match(capture({ f: 'jsonp', callback: 'jQuery_1.cb' }, {}), /^jQuery_1\.cb\(/)
})

test('gli errori riportano il codice Subsonic', () => {
	let out = ''
	const res = { type() { return res }, send(b: string) { out = b } }
	sendError({ query: { f: 'json' } } as never, res as never, new SubsonicError(70, 'niente'))
	assert.deepEqual(JSON.parse(out)['subsonic-response'].error, { code: 70, message: 'niente' })
})

test('an error after the reply has begun cuts it instead of throwing', () => {
	let cut = false
	const res = { headersSent: true, destroy() { cut = true }, type() { throw new Error('headers already sent') } }
	sendError({ query: {} } as never, res as never, new SubsonicError(0, 'a meta'))
	assert.ok(cut)
})
