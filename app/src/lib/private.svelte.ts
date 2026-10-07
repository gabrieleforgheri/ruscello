/* Private session, like Spotify (owner's choice, 07/10/2026): on this device only, what plays
 * does not count (the server is told with privata=1: no listens, so no history, stats, Home
 * recommendations or mixes from it), and the app's own recents are not written. Ends by itself
 * after 6 hours, as on Spotify. No imports: the player and recents read it. */
const KEY = 'yg-music:sessione-privata'
const HOURS = 6

const read = () => {
	try {
		return Number(localStorage.getItem(KEY)) || 0
	} catch {
		return 0
	}
}
export const privacy = $state({ until: read() })
let timer: ReturnType<typeof setTimeout> | undefined

function arm() {
	clearTimeout(timer)
	const left = privacy.until - Date.now()
	if (left > 0) timer = setTimeout(() => setPrivate(false), Math.min(left, 2 ** 31 - 1))
	else if (privacy.until) setPrivate(false)
}

export const isPrivate = () => privacy.until > Date.now()

export function setPrivate(on: boolean) {
	privacy.until = on ? Date.now() + HOURS * 3_600_000 : 0
	try {
		if (on) localStorage.setItem(KEY, String(privacy.until))
		else localStorage.removeItem(KEY)
	} catch {}
	arm()
}

arm()
