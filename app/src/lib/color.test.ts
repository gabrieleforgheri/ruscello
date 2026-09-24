import { test } from 'node:test'
import assert from 'node:assert/strict'
import { css, extract } from './color.ts'

const fill = (n: number, rgb: number[]) => Array.from({ length: n }, () => [...rgb, 255]).flat()

test('vince la tinta accesa, anche se meno diffusa del nero', () => {
	const c = extract([...fill(80, [10, 10, 10]), ...fill(20, [220, 30, 30])])!
	assert.ok(c.h < 0.05 || c.h > 0.95, 'rosso')
	assert.ok(c.v <= 0.56 && c.s >= 0.62, 'scurito e saturo abbastanza per il testo bianco')
})

test('una copertina in bianco e nero da\' un grigio, non una tinta inventata', () => {
	const c = extract(fill(100, [120, 120, 120]))!
	assert.equal(c.s, 0)
	assert.ok(c.v >= 0.22 && c.v <= 0.42)
})

test('da HSV a colore CSS', () => {
	assert.equal(css({ h: 0, s: 1, v: 1 }), 'rgb(255 0 0)')
	assert.equal(css({ h: 1 / 3, s: 1, v: 0.5 }), 'rgb(0 128 0)')
})
