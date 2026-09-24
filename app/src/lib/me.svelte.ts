/* Chi e' collegato: il nome utente di Ruscello, per l'iniziale in cima alla
 * Home e il menu. Lo dice il server dalla sessione (src/app.ts, /app/api/io). */
export const me = $state({ name: '', admin: false })
fetch('/app/api/io', { credentials: 'same-origin' })
	.then((r) => (r.ok ? r.json() : undefined))
	.then((d) => d && Object.assign(me, { name: d.username, admin: d.admin }))
	.catch(() => {})
