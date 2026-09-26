/* Il messaggio breve in basso, sopra il mini player ("Aggiunto alla coda"). */
export type ToastAction = { label: string; run: () => void }
export const toasts = $state<{ text: string; key: number; action?: ToastAction }[]>([])
let key = 0

/** Con un'azione ("Annulla") resta di piu', per dare il tempo di toccarla. */
export function toast(text: string, action?: ToastAction) {
	const item = { text, key: ++key, action }
	toasts.splice(0, toasts.length, item)
	setTimeout(() => {
		const i = toasts.findIndex((x) => x.key === item.key)
		if (i >= 0) toasts.splice(i, 1)
	}, action ? 5000 : 2600)
}
