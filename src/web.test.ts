import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settingsJs } from './web.ts'

test('settings.js: riempie il template e lascia vuote le chiavi non impostate', () => {
	const out = settingsJs('window.A = "${A}";\nwindow.B = "${B}";', { A: 'x' })
	assert.equal(out, 'window.A = "x";\nwindow.B = "";')
})

test('settings.js: un valore non puo\' uscire dalla stringa JS', () => {
	// il nome del server arriva dal pannello: apici e a capo non devono
	// diventare codice eseguito nella pagina di login
	const out = settingsJs('window.N = "${N}";', { N: 'a"; alert(1); "\n' })
	const window: Record<string, string> = {}
	new Function('window', out)(window)
	assert.equal(window.N, 'a"; alert(1); "\n')
})
