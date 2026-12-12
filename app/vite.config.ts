import { defineConfig, type Plugin } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// In sviluppo /rest e /auth vanno a un Ruscello locale (o a un finto), cosi'
// il cookie della sessione vale come in produzione.
const ruscello = process.env.RUSCELLO ?? 'http://127.0.0.1:4533'

/** sw.js con la lista dei file del guscio, che cambia a ogni build. */
function serviceWorker(): Plugin {
	return {
		name: 'yg-music-sw',
		apply: 'build',
		generateBundle(_, bundle) {
			const files = ['/app/', ...Object.keys(bundle).map((f) => `/app/${f}`), '/app/fonti/plus-jakarta-sans-latin.woff2', '/app/fonti/plus-jakarta-sans-latin-ext.woff2']
			const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10)
			const source = readFileSync('sw.js', 'utf8').replace('__SHELL__', JSON.stringify(files)).replace('__VERSION__', JSON.stringify(version))
			this.emitFile({ type: 'asset', fileName: 'sw.js', source })
		}
	}
}

export default defineConfig({
	base: '/app/',
	// la versione mostrata nelle impostazioni: la data della build
	define: { __VERSION__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
	plugins: [svelte(), serviceWorker()],
	server: { proxy: { '/rest': ruscello, '/auth': ruscello, '/brand': ruscello, '/app/api': ruscello } },
	// ospite.html: the Jam page for guests without an account (src/guest.ts)
	build: { target: 'safari16', assetsInlineLimit: 0, rollupOptions: { input: { main: 'index.html', ospite: 'ospite.html' } } }
})
