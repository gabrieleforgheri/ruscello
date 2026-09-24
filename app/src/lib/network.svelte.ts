/* In linea o no (Connectivity.swift): decide cosa mostra la Home e se una
 * pagina va presa dai download. navigator.onLine dice solo se c'e' una rete;
 * un server che non risponde lo segnala api() con reportOffline(). */
export const online = $state({ value: navigator.onLine })
addEventListener('online', () => {
	online.value = true
})
addEventListener('offline', () => {
	online.value = false
})
