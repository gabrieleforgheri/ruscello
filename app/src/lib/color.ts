import { coverUrl } from './subsonic.ts'

/* Il colore della copertina che tinge intestazioni, mini player e player
 * grande. Da DominantColor.swift di Navify: non la media dei pixel, che sulle
 * copertine scure da' sempre un grigio fangoso, ma la tinta piu' presente fra
 * quelle sature, portata a una luminosita' su cui il testo bianco si legge. */

export type HSV = { h: number; s: number; v: number }

function hsv(r: number, g: number, b: number): HSV {
	const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
	let h = 0
	if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
	return { h: ((h * 60 + 360) % 360) / 360, s: max ? d / max : 0, v: max }
}

/** Da pixel RGBA alla tinta; null se l'immagine non ha pixel. */
export function extract(px: Uint8ClampedArray | number[]): HSV | null {
	const N = 24
	const score = new Array(N).fill(0), hs = new Array(N).fill(0), ss = new Array(N).fill(0), vs = new Array(N).fill(0)
	let grey = 0, greyV = 0
	for (let i = 0; i < px.length; i += 4) {
		const c = hsv(px[i]! / 255, px[i + 1]! / 255, px[i + 2]! / 255)
		// nero, bianco e grigi non danno tinta: si contano a parte
		if (c.s <= 0.2 || c.v <= 0.15 || c.v >= 0.98) {
			grey++
			greyV += c.v
			continue
		}
		const b = Math.min(N - 1, Math.floor(c.h * N))
		// il peso cresce in fretta con la saturazione: vince la tinta piu' accesa
		const w = c.s ** 3 * Math.min(c.v * 1.5, 1)
		score[b] += w
		hs[b] += c.h * w
		ss[b] += c.s * w
		vs[b] += c.v * w
	}
	const best = score.indexOf(Math.max(...score))
	if (!score[best] || score[best] <= grey * 0.02) {
		// copertina senza colore: un grigio della stessa luminosita'
		return grey ? { h: 0, s: 0, v: Math.min(Math.max(greyV / grey, 0.22), 0.42) } : null
	}
	const w = score[best]
	return {
		h: hs[best] / w,
		s: Math.min(Math.max((ss[best] / w) * 1.25, 0.62), 0.96),
		v: Math.min(Math.max(vs[best] / w, 0.38), 0.56)
	}
}

/** #rrggbb: la forma che theme-color capisce ovunque. */
export function hex(c: HSV): string {
	return '#' + css(c).match(/\d+/g)!.map((n) => Number(n).toString(16).padStart(2, '0')).join('')
}

export function css({ h, s, v }: HSV): string {
	const f = (n: number) => {
		const k = (n + h * 6) % 6
		return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
	}
	return `rgb(${f(5)} ${f(3)} ${f(1)})`
}

/** Il mini player: la stessa tinta, molto piu' scura. */
export const darkened = (c: HSV): HSV => ({ h: c.h, s: Math.min(c.s, 0.75), v: Math.min(c.v * 0.5, 0.26) })

const cache = new Map<string, Promise<HSV | null>>()

/** La tinta di una copertina (dalla cache se gia' vista). */
export function tintOf(coverId: string | undefined): Promise<HSV | null> {
	if (!coverId) return Promise.resolve(null)
	let p = cache.get(coverId)
	if (!p) {
		p = new Promise((resolve) => {
			const img = new Image()
			img.onload = () => {
				try {
					const side = 40
					const canvas = document.createElement('canvas')
					canvas.width = canvas.height = side
					const ctx = canvas.getContext('2d', { willReadFrequently: true })!
					ctx.drawImage(img, 0, 0, side, side)
					resolve(extract(ctx.getImageData(0, 0, side, side).data))
				} catch {
					resolve(null)
				}
			}
			img.onerror = () => resolve(null)
			img.src = coverUrl(coverId, 120)
		})
		cache.set(coverId, p)
	}
	return p
}
