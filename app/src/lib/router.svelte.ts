/* Le pagine dell'app sono indirizzi veri (/app/album/12): il server risponde
 * con index.html a ognuno (src/app.ts), e un link condiviso o una ricarica
 * riaprono la stessa pagina. */

export type Route = { name: 'home' } | { name: 'album'; id: string }

function parse(path: string): Route {
	const m = path.match(/^\/app\/album\/([^/]+)/)
	if (m) return { name: 'album', id: decodeURIComponent(m[1]!) }
	return { name: 'home' }
}

export const router = $state({ route: parse(location.pathname) })

export function go(path: string) {
	history.pushState({ app: true }, '', path)
	router.route = parse(path)
}

export function back() {
	if (history.state?.app) history.back()
	else go('/app/')
}

addEventListener('popstate', () => {
	router.route = parse(location.pathname)
})
