import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loginNotice, settingsJs, skipReleaseNotes } from './web.ts'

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

test('avviso del login: vuoto non aggiunge niente, il testo non diventa codice, https diventa un link', () => {
	assert.equal(loginNotice('  '), '')
	const out = loginNotice('Crea la password su https://yrb4g.com/account/musica. <script>alert(1)</script> "x"')
	assert.ok(out.includes('<a href=\\"https://yrb4g.com/account/musica\\" target=\\"_blank\\" rel=\\"noopener\\">yrb4g.com/account/musica</a>.'))
	assert.ok(!out.includes('<script>alert'))
	assert.equal(out.match(/<\/script>/g)?.length, 1, 'solo la chiusura dello script iniettato')
	assert.ok(!loginNotice('http://esempio.it').includes('<a '), 'solo https')
})

test('finestra "nuova versione": si scrive la versione come la salva Feishin, solo se sensata', () => {
	assert.equal(skipReleaseNotes('1.17.0'), `<script>localStorage.setItem('version',"\\"1.17.0\\"")</script>`)
	assert.equal(skipReleaseNotes('1"</script>'), '')
})
