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
		// t('chiave', ...) e tn(n, 'uno', 'molti')
		const keys = [
			...[...src.matchAll(/(?<![\w.$])t\(\s*(['"])((?:(?!\1)[^\\]|\\.)+)\1/g)].map((m) => m[2]!),
			...[...src.matchAll(/(?<![\w.$])tn\([^,]+,\s*'([^']+)',\s*'([^']+)'/g)].flatMap((m) => [m[1]!, m[2]!])
		]
		for (const key of keys) if (!(key.replace(/\\'/g, "'") in en)) missing.add(`${f}: ${key}`)
	}
	assert.deepEqual([...missing], [])
})
