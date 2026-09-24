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
