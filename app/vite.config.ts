import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// In sviluppo /rest e /auth vanno a un Ruscello locale (npm run dev nella
// cartella di sopra), cosi' il cookie della sessione vale come in produzione.
const ruscello = process.env.RUSCELLO ?? 'http://127.0.0.1:4533'

export default defineConfig({
	base: '/app/',
	plugins: [svelte()],
	server: { proxy: { '/rest': ruscello, '/auth': ruscello, '/brand': ruscello } },
	build: { target: 'safari16', assetsInlineLimit: 0 }
})
