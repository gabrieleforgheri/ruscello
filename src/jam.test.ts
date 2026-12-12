import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { initSecrets } from './secrets.ts'
import { createUser, initDb } from './db.ts'
import * as jam from './jam.ts'

const dir = mkdtempSync(join(tmpdir(), 'ruscello-jam-'))
initSecrets(dir)
initDb(dir)
const host = createUser('ospitante', 'x'.repeat(12), false)
const friend = createUser('amica', 'x'.repeat(12), false)

const app = express()
app.use(express.json())
const api = express.Router()
api.use((req, _res, next) => ((req.user = Number(req.get('x-user')) === friend.id ? friend : host), next()))
jam.memberRoutes(api, async () => [])
app.use('/api', api)
app.use('/ospiti', jam.guestRouter(async () => []))
const server = app.listen(0)
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
after(() => (jam._reset(), server.close()))

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
	fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })

test('a Jam: members and guests join, guests only in person, control as the host allows, ends for all', async () => {
	const { id } = (await (await call('POST', '/api/jam')).json()) as { id: string }
	assert.equal(((await (await call('POST', '/api/jam')).json()) as { id: string }).id, id, 'one live Jam per host')
	assert.equal((await call('GET', `/ospiti/${id}`)).status, 200)

	// a Ruscello user may listen remotely
	const m = (await (await call('POST', `/api/jam/${id}/entra`, { mode: 'remote' }, { 'x-user': String(friend.id) })).json()) as { mode: string }
	assert.equal(m.mode, 'remote')

	// a guest: a name, then a key; never remote
	assert.equal((await call('POST', `/ospiti/${id}/entra`, { name: '' })).status, 400)
	const { key } = (await (await call('POST', `/ospiti/${id}/entra`, { name: 'Luca', mode: 'remote' })).json()) as { key: string }
	assert.match(key, /^[\w-]+\.[\w-]+$/)
	const g = { 'x-jam-ospite': key }
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'next' }, { 'x-jam-ospite': key.slice(0, -1) + 'A' })).status, 404, 'wrong key')
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'next' }, { 'x-jam-ospite': key.slice(0, -1) + 'é' })).status, 404, 'a key of another byte length is just wrong')
	assert.equal((await call('GET', `/ospiti/${id}/cerca?q=x&chiave=${key}`)).status, 404, 'the key in the query only for the event stream')
	assert.equal((await call('POST', `/ospiti/${id}/aggiungi`, { ids: ['tr-999999999999'] }, g)).status, 400, 'guests add only songs already known')
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'next' }, g)).status, 204, 'allowed by default')
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'rm -rf' }, g)).status, 400)
	assert.equal((await call('PUT', `/api/jam/${id}/impostazioni`, { allow: false }, { 'x-user': String(friend.id) })).status, 404, 'only the host')
	assert.equal((await call('PUT', `/api/jam/${id}/impostazioni`, { allow: false })).status, 204)
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'next' }, g)).status, 403, 'add-only now')
	assert.equal((await call('POST', `/api/jam/${id}/stato`, { playing: true }, { 'x-user': String(friend.id) })).status, 404, 'only the host plays')

	// the host leaves: the Jam and its link are gone
	assert.equal((await call('POST', `/api/jam/${id}/esci`)).status, 204)
	assert.equal((await call('GET', `/ospiti/${id}`)).status, 404)
	assert.equal((await call('POST', `/ospiti/${id}/comando`, { name: 'next' }, g)).status, 404)
})
