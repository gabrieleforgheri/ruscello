/* L'installazione come app: Chrome ed Edge (Android e computer) offrono
 * l'evento beforeinstallprompt, che si tiene per il bottone "Installa"; su
 * iPhone non c'e' e si spiegano i passi (InstallSheet). Un evento si usa una
 * volta sola. */
type Prompt = { prompt: () => Promise<unknown> }
export const install = $state<{ prompt?: Prompt }>({})

addEventListener('beforeinstallprompt', (e) => {
	e.preventDefault()
	install.prompt = e as unknown as Prompt
})
addEventListener('appinstalled', () => {
	install.prompt = undefined
})

export async function promptInstall() {
	const p = install.prompt
	install.prompt = undefined
	await p?.prompt()
}

/** Already opened as an installed app (Home screen, Dock, Chrome/Edge app window). */
export const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/* Safari on a Mac (17+, macOS Sonoma) has no install event but "File → Add to Dock", which
 * makes a real app in the Dock: "Install app" explains the steps there (owner's choice,
 * 07/10/2026; a signed native Mac app needs an Apple Developer account, not now). */
const ua = navigator.userAgent
export const macSafari =
	!standalone && navigator.platform === 'MacIntel' && navigator.maxTouchPoints <= 1 && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\/|Firefox|OPR\//.test(ua) && Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 17
