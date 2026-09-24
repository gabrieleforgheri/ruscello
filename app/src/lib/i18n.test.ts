import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Ogni testo passato a t() o tn() ha la sua traduzione inglese: un testo
// nuovo senza traduzione comparirebbe in italiano a chi ha il telefono in inglese.
test('ogni testo ha la traduzione inglese', () => {
	const en = JSON.parse(readFileSync(new URL('./en.json', import.meta.url), 'utf8'))
	const root = new URL('..', import.meta.url).pathname
	const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(svelte|ts)$/.test(f) && !f.endsWith('.test.ts'))
	const missing = new Set<string>()
	for (const f of files) {
		const src = readFileSync(join(root, f), 'utf8')
		for (const [, args] of src.matchAll(/\btn?\(([^)]*)\)/g))
			for (const [, key] of args!.matchAll(/'((?:[^'\\]|\\.)+)'/g)) if (!(key! in en)) missing.add(`${f}: ${key}`)
	}
	assert.deepEqual([...missing], [])
})
