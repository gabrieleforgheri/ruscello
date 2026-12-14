import { connect, startConnect } from './connect.svelte.ts'
import { explicit } from './explicit.svelte.ts'
import { warmth } from './prefetch.ts'

/* Chi e' collegato: il nome utente di Ruscello, per l'iniziale in cima alla
 * Home e il menu, e se Connect e' acceso. Lo dice il server dalla sessione
 * (src/app.ts, /app/api/io). */
export const me = $state({ name: '', avatar: null as string | null, admin: false, searchTypingMs: 400, likedGenresMin: 30, likedGenresMax: 15, wordLyricsRetryMs: 11000 })
// aperta senza rete: si riprova quando torna, o Connect restava spento fino a una riapertura
const load = () =>
	fetch('/app/api/io', { credentials: 'same-origin' })
		.then((r) => (r.ok ? r.json() : undefined))
		.then((d) => {
			if (!d) return
			Object.assign(me, { name: d.username, avatar: d.avatar ?? null, admin: d.admin, searchTypingMs: d.searchTypingMs ?? me.searchTypingMs, likedGenresMin: d.likedGenresMin ?? me.likedGenresMin, likedGenresMax: d.likedGenresMax ?? me.likedGenresMax, wordLyricsRetryMs: d.wordLyricsRetryMs ?? me.wordLyricsRetryMs })
			if (typeof d.warmAhead === 'number') warmth.ahead = d.warmAhead
			explicit.on = d.explicit !== false
			connect.enabled = d.connect !== false
			startConnect()
		})
		.catch(() => addEventListener('online', load, { once: true }))
load()
