import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, PARAMS, SECTIONS, invalid } from './params.ts'

test('ogni param() del codice esiste, e ogni parametro sta in una sezione', () => {
	const dir = import.meta.dirname
	const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
	const used = files.flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/param\('(\w+)'\)/g)].map((m) => m[1]!))
	assert.ok(used.length > 40)
	assert.deepEqual(used.filter((k) => !(k in DEFAULT_SETTINGS)), [])
	const sections = new Set(SECTIONS.map(([id]) => id))
	assert.deepEqual(PARAMS.filter((p) => !sections.has(p.section)).map((p) => p.key), [])
	assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length)
	for (const p of PARAMS) assert.equal(invalid(p.key, p.default), undefined, p.key)
})

test('un valore fuori posto non si salva', () => {
	assert.match(invalid('scrobbleAfterPercent', '120')!, /al massimo 100/)
	assert.match(invalid('scrobbleAfterPercent', 'tanto')!, /numero/)
	assert.match(invalid('scrobbleAfterPercent', '')!, /numero/)
	assert.match(invalid('preferredQuality', 'wav')!, /non previsto/)
	assert.match(invalid('nonEsiste', '1')!, /sconosciuto/)
	assert.equal(invalid('serverName', 'qualsiasi'), undefined)
})
