/* Il messaggio breve in basso, sopra il mini player ("Aggiunto alla coda"). */
export const toasts = $state<{ text: string; key: number }[]>([])
let key = 0

export function toast(text: string) {
	const item = { text, key: ++key }
	toasts.splice(0, toasts.length, item)
	setTimeout(() => {
		const i = toasts.findIndex((x) => x.key === item.key)
		if (i >= 0) toasts.splice(i, 1)
	}, 2600)
}
