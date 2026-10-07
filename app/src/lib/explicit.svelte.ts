/* Explicit songs for this account (server setting, /app/api/io and /impostazioni): off, they
 * are greyed out and skipped, like Spotify. No imports: the player reads it, and me.svelte.ts
 * (which fills it) imports Connect, which imports the player. */
export const explicit = $state({ on: true })

export const blocked = (s: { explicitStatus?: string }) => !explicit.on && s.explicitStatus === 'explicit'

export async function setExplicit(on: boolean) {
	const res = await fetch('/app/api/impostazioni', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ explicit: on }) })
	if (!res.ok) throw new Error(String(res.status))
	explicit.on = on
}
