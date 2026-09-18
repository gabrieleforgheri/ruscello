import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestedQuality } from './quality.ts'

import type { Quality } from './quality.ts'
const q = (format?: string, max?: number, fallback: Quality = 'mp3_320') =>
	requestedQuality(format, max, fallback)

test('senza richiesta vale la predefinita del server', () => {
	assert.equal(q(undefined, undefined), 'mp3_320')
	assert.equal(q(undefined, 0), 'mp3_320', 'maxBitRate=0 significa nessun limite')
	assert.equal(q('', undefined, 'flac'), 'flac')
})

test('format=raw significa originale, quindi lossless', () => {
	assert.equal(q('raw'), 'flac')
	assert.equal(q('raw', 128), 'flac', 'raw vince sul tetto: il client chiede di non convertire')
})

test('il client puo chiedere esplicitamente il formato', () => {
	assert.equal(q('flac'), 'flac')
	assert.equal(q('mp3', undefined, 'flac'), 'mp3_320')
})

test('maxBitRate e un tetto e non viene mai superato', () => {
	assert.equal(q('flac', 320), 'mp3_320', 'lossless chiesto ma tetto a 320')
	assert.equal(q(undefined, 128, 'flac'), 'mp3_128')
	assert.equal(q(undefined, 192, 'flac'), 'mp3_128', 'sotto 320 si scende, non si supera il tetto')
	assert.equal(q(undefined, 1411, 'mp3_320'), 'mp3_320', 'un tetto alto non alza la predefinita')
	assert.equal(q('mp3', 1000), 'mp3_320')
})
