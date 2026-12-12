import { toast } from './toast.svelte.ts'
import { t } from './i18n.ts'

/* "Share this story": the story drawn as a 1080×1920 picture, like Spotify's, handed to
 * the system share sheet (phone) or downloaded (computer). */

export type Story = {
	/** two or three colours of the glow behind */
	colors: string[]
	ink: string
	kicker?: string
	big?: string
	lines?: string[]
	/** numbered rows (top songs, artists, genres) */
	list?: string[]
	image?: string
	round?: boolean
	/** the summary card: label → value pairs */
	pairs?: [string, string][]
}

const W = 1080
const H = 1920
const FONT = "'Unbounded', 'Plus Jakarta Sans', sans-serif"

function load(src: string): Promise<HTMLImageElement | undefined> {
	return new Promise((ok) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => ok(img)
		img.onerror = () => ok(undefined)
		img.src = src
	})
}

/** Text wrapped to `max` width, centred, from `y`; returns where it ended. */
function wrap(c: CanvasRenderingContext2D, text: string, y: number, max: number, lh: number): number {
	const words = text.split(' ')
	let line = ''
	for (const w of words) {
		const next = line ? `${line} ${w}` : w
		if (c.measureText(next).width > max && line) {
			c.fillText(line, W / 2, y)
			y += lh
			line = w
		} else line = next
	}
	if (line) c.fillText(line, W / 2, y)
	return y + lh
}

export async function draw(s: Story): Promise<Blob> {
	await document.fonts.load(`900 80px ${FONT}`).catch(() => {})
	const canvas = document.createElement('canvas')
	canvas.width = W
	canvas.height = H
	const c = canvas.getContext('2d')!
	c.fillStyle = '#121212'
	c.fillRect(0, 0, W, H)
	s.colors.forEach((col, i) => {
		const x = i % 2 ? W * 0.85 : W * 0.15
		const y = i === 0 ? 0 : i === 1 ? H : H / 2
		const g = c.createRadialGradient(x, y, 0, x, y, W * 0.9)
		g.addColorStop(0, col)
		g.addColorStop(1, 'transparent')
		c.fillStyle = g
		c.fillRect(0, 0, W, H)
	})
	c.textAlign = 'center'
	c.fillStyle = s.ink
	let y = 300
	if (s.image) {
		const img = await load(s.image)
		if (img) {
			const size = 520
			c.save()
			c.beginPath()
			if (s.round) c.arc(W / 2, y + size / 2, size / 2, 0, Math.PI * 2)
			else c.rect((W - size) / 2, y, size, size)
			c.clip()
			c.drawImage(img, (W - size) / 2, y, size, size)
			c.restore()
			y += size + 110
		}
	}
	if (s.kicker) {
		c.font = `800 52px ${FONT}`
		y = wrap(c, s.kicker, y, W - 160, 66) + 20
	}
	if (s.big) {
		c.font = `900 ${s.big.length > 8 ? 110 : 220}px ${FONT}`
		y = wrap(c, s.big, y + (s.big.length > 8 ? 90 : 180), W - 120, s.big.length > 8 ? 120 : 220) + 20
	}
	c.font = `600 40px 'Plus Jakarta Sans', sans-serif`
	for (const l of s.lines ?? []) y = wrap(c, l, y, W - 200, 54)
	if (s.list) {
		c.textAlign = 'left'
		c.font = `800 54px ${FONT}`
		s.list.forEach((l, i) => c.fillText(`${i + 1}  ${l.length > 22 ? l.slice(0, 21) + '…' : l}`, 130, y + 40 + i * 96))
		y += 40 + s.list.length * 96
	}
	if (s.pairs) {
		c.textAlign = 'left'
		s.pairs.forEach(([k, v], i) => {
			const x = i % 2 ? W / 2 + 20 : 110
			const py = y + 60 + Math.floor(i / 2) * 190
			c.font = `600 32px 'Plus Jakarta Sans', sans-serif`
			c.globalAlpha = 0.7
			c.fillText(k, x, py)
			c.globalAlpha = 1
			c.font = `800 50px ${FONT}`
			c.fillText(v.length > 16 ? v.slice(0, 15) + '…' : v, x, py + 66)
		})
	}
	c.textAlign = 'center'
	c.font = `700 34px ${FONT}`
	c.globalAlpha = 0.8
	c.fillText('yG Music · Wrapped', W / 2, H - 90)
	return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('canvas'))), 'image/png'))
}

export async function shareStory(s: Story, name: string) {
	// a canvas does not wait for a web font: without this the first picture comes in the fallback
	await Promise.all(['800 50px Unbounded', '900 50px Unbounded'].map((f) => document.fonts.load(f))).catch(() => {})
	let blob: Blob
	try {
		blob = await draw(s)
	} catch {
		// an image without CORS made the canvas unreadable: once more without it
		blob = await draw({ ...s, image: undefined })
	}
	const file = new File([blob], `${name}.png`, { type: 'image/png' })
	if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {})
	const a = document.createElement('a')
	a.href = URL.createObjectURL(file)
	a.download = file.name
	a.click()
	setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
	toast(t('Immagine salvata'))
}
