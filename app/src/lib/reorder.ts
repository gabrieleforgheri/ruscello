/* Riordinare una lista trascinando la maniglia di una riga (la coda, la
 * modifica di una playlist). Le righe hanno [data-row], la maniglia
 * .handle con touch-action: none, cosi' il browser non scorre la pagina. */

export function reorder(list: HTMLElement, opts: { onmove: (from: number, to: number) => void }) {
	let o = opts
	let row: HTMLElement | null = null
	let rows: HTMLElement[] = []
	let from = 0, to = 0, y0 = 0, h = 0, id = 0

	const down = (e: PointerEvent) => {
		const handle = (e.target as Element).closest('.handle')
		if (!handle || !list.contains(handle)) return
		row = handle.closest('[data-row]')
		if (!row) return
		e.preventDefault()
		rows = [...list.querySelectorAll<HTMLElement>('[data-row]')]
		from = to = rows.indexOf(row)
		y0 = e.clientY
		h = row.offsetHeight
		id = e.pointerId
		handle.setPointerCapture?.(e.pointerId)
		row.classList.add('lifted')
		for (const r of rows) if (r !== row) r.style.transition = 'transform 0.2s'
	}
	const move = (e: PointerEvent) => {
		if (!row || e.pointerId !== id) return
		e.preventDefault()
		const dy = e.clientY - y0
		row.style.transform = `translateY(${dy}px)`
		to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)))
		rows.forEach((r, i) => {
			if (r === row) return
			const shift = from < to && i > from && i <= to ? -h : from > to && i < from && i >= to ? h : 0
			r.style.transform = shift ? `translateY(${shift}px)` : ''
		})
	}
	const up = (e: PointerEvent) => {
		if (!row || e.pointerId !== id) return
		row.classList.remove('lifted')
		for (const r of rows) {
			r.style.transform = ''
			r.style.transition = ''
		}
		row = null
		if (to !== from) o.onmove(from, to)
	}
	list.addEventListener('pointerdown', down)
	list.addEventListener('pointermove', move)
	list.addEventListener('pointerup', up)
	list.addEventListener('pointercancel', up)
	return {
		update(n: typeof opts) {
			o = n
		},
		destroy() {
			list.removeEventListener('pointerdown', down)
			list.removeEventListener('pointermove', move)
			list.removeEventListener('pointerup', up)
			list.removeEventListener('pointercancel', up)
		}
	}
}
