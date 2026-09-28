/* I gesti col dito, con i Pointer Events: tornare indietro dal bordo,
 * trascinare giu' il player e i menu, scorrere una riga per metterla in coda.
 *
 * CHI PRENDE IL TOCCO. Nel browser uno scorrimento lo decide `touch-action`
 * dell'elemento toccato, prima di noi: i gesti orizzontali stanno su
 * elementi con `touch-action: pan-y` (lo scorrimento verticale resta al
 * browser, l'orizzontale arriva qui); quelli verticali solo su zone senza
 * scorrimento (`touch-action: none`: la testata di un menu). La copertina del
 * player fa eccezione: `pan-y`, e un touchmove non passivo toglie al browser
 * solo il tirare giu' da in cima (NowPlaying.svelte). Un tocco preso dal
 * browser arriva come pointercancel.
 *
 * LA LEZIONE DI NAVIFY (README, "Gesti con tocchi veri"): il gesto parte
 * solo oltre una soglia e nella sua direzione, e un tocco annullato rimette
 * tutto a posto, o la riga resta spostata. */

export type DragOptions = {
	axis: 'x' | 'y'
	/** Decide se questo movimento e' nostro (es. solo verso destra, solo dal bordo). */
	canStart?: (delta: number, startX: number, startY: number, target: Element) => boolean
	move: (delta: number) => void
	/** delta finale e velocita' in px/ms nella direzione dell'asse; (0, 0) se annullato. */
	end: (delta: number, velocity: number) => void
	threshold?: number
}

export function drag(node: HTMLElement, options: DragOptions) {
	let opts = options
	let id: number | null = null
	let target: Element = node
	let x0 = 0, y0 = 0, active = false, last = 0, lastT = 0, v = 0, dragged = false

	const down = (e: PointerEvent) => {
		if (e.pointerType === 'mouse' && e.button !== 0) return
		id = e.pointerId
		target = e.target as Element
		x0 = e.clientX
		y0 = e.clientY
		active = false
		v = 0
	}
	const move = (e: PointerEvent) => {
		if (e.pointerId !== id) return
		const along = opts.axis === 'x' ? e.clientX - x0 : e.clientY - y0
		const across = opts.axis === 'x' ? e.clientY - y0 : e.clientX - x0
		if (!active) {
			const threshold = opts.threshold ?? 10
			if (Math.abs(along) < threshold && Math.abs(across) < threshold) return
			if (Math.abs(across) > Math.abs(along) || (opts.canStart && !opts.canStart(along, x0, y0, target))) {
				id = null
				return
			}
			active = true
			node.setPointerCapture?.(e.pointerId)
			lastT = e.timeStamp
		}
		e.preventDefault()
		const dt = e.timeStamp - lastT
		if (dt > 0) v = 0.7 * ((along - last) / dt) + 0.3 * v
		last = along
		lastT = e.timeStamp
		opts.move(along)
	}
	const finish = (e: PointerEvent, cancelled: boolean) => {
		if (e.pointerId !== id) return
		id = null
		if (!active) return
		active = false
		dragged = true
		setTimeout(() => (dragged = false), 0)
		if (cancelled) opts.end(0, 0)
		else opts.end(last, v)
		last = 0
	}
	const up = (e: PointerEvent) => finish(e, false)
	const cancel = (e: PointerEvent) => finish(e, true)
	// il clic che segue un trascinamento non deve aprire quello che c'era sotto
	const click = (e: MouseEvent) => {
		if (dragged) {
			e.stopPropagation()
			e.preventDefault()
		}
	}
	node.addEventListener('pointerdown', down)
	node.addEventListener('pointermove', move, { passive: false })
	node.addEventListener('pointerup', up)
	node.addEventListener('pointercancel', cancel)
	node.addEventListener('click', click, true)
	return {
		update(o: DragOptions) {
			opts = o
		},
		destroy() {
			node.removeEventListener('pointerdown', down)
			node.removeEventListener('pointermove', move)
			node.removeEventListener('pointerup', up)
			node.removeEventListener('pointercancel', cancel)
			node.removeEventListener('click', click, true)
		}
	}
}

/* IL DOPPIO TOCCO SU UNA LISTA CHE SI ACCORCIA. Togliere una riga (o svuotare
 * la coda) fa salire quelle sotto, e il secondo tocco di un doppio tocco cadeva
 * sulla riga arrivata sotto il dito: ne toglieva o ne suonava un'altra. Per un
 * attimo i tocchi sulle righe si ignorano: un doppio tocco sta sotto i 300 ms,
 * chi toglie apposta anche la riga dopo aspetta di vederla salire. */
const SETTLE_MS = 400
let shiftedAt = -Infinity

/** Un tocco che sposta le righe: false (e non conta) se arriva mentre si assestano. */
export function shifting(now = performance.now()): boolean {
	if (now - shiftedAt < SETTLE_MS) return false
	shiftedAt = now
	return true
}

/** Un tocco su una riga che non sposta niente (suonarla): passa solo a righe ferme. */
export const settled = (now = performance.now()) => now - shiftedAt >= SETTLE_MS
