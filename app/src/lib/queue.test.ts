import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoplay, clearUpcoming, current, enqueue, entry, keep, move, remove, renew, setShuffle, sprinkle, start, startShuffled, step, upcoming, type Queue } from './queue.ts'

// Gli stessi casi di QueueOrderingTests.swift in Navify, piu' i nostri.
const songs = (...ids: string[]) => ids.map((id) => ({ id, title: id }))
const ids = (q: Queue) => upcoming(q).map((e) => e.song.id)

test('"Aggiungi alla coda" va prima dei brani della sorgente', () => {
	const q = enqueue(start(songs('a', 'b', 'c', 'd'), 0, false), songs('x'), 'last')
	assert.deepEqual(ids(q), ['x', 'b', 'c', 'd'])
})

test('"Riproduci dopo" passa davanti ai manuali gia\' in coda', () => {
	let q = start(songs('a', 'b', 'c'), 0, false)
	q = enqueue(q, songs('x'), 'last')
	q = enqueue(q, songs('y'), 'next')
	assert.deepEqual(ids(q), ['y', 'x', 'b', 'c'])
})

test('accendendo lo shuffle i manuali restano davanti', () => {
	let q = start(songs('a', 'b', 'c', 'd', 'e'), 0, false)
	q = enqueue(q, songs('x', 'y'), 'last')
	q = setShuffle(q, true)
	const after = ids(q)
	assert.deepEqual(after.slice(0, 2), ['x', 'y'])
	assert.deepEqual(new Set(after.slice(2)), new Set(['b', 'c', 'd', 'e']))
	assert.equal(q.list[q.index]!.song.id, 'a', 'il brano in corso non cambia')
})

test('spegnendo lo shuffle torna l\'ordine della sorgente, manuali davanti', () => {
	let q = start(songs('a', 'b', 'c', 'd'), 0, false)
	q = setShuffle(q, true)
	q = enqueue(q, songs('x'), 'last')
	q = setShuffle(q, false)
	assert.deepEqual(ids(q), ['x', 'b', 'c', 'd'])
})

test('shuffle acceso e spento non duplica il brano in corso (voci copiate come nel $state)', () => {
	const copy = (q: Queue): Queue => ({ ...q, list: q.list.map((e) => ({ ...e })), source: q.source.map((e) => ({ ...e })) })
	let q = start(songs('a', 'b', 'c', 'd'), 0, false)
	q = setShuffle(copy(q), true)
	q = setShuffle(copy(q), false)
	assert.deepEqual(ids(q), ['b', 'c', 'd'])
	q = setShuffle(copy(q), true)
	assert.equal(q.list.length, 4)
})

test('una sorgente nuova svuota la coda manuale', () => {
	let q = start(songs('a', 'b'), 0, false)
	q = enqueue(q, songs('x'), 'last')
	q = start(songs('p', 'q'), 0, q.shuffle)
	assert.deepEqual(ids(q), ['q'])
})

test('con lo shuffle il brano scelto parte per primo', () => {
	const q = start(songs('a', 'b', 'c', 'd'), 2, true)
	assert.equal(q.list[q.index]!.song.id, 'c')
	assert.equal(q.list.length, 4)
})

test('lo stesso brano due volte: si toglie solo la voce scelta', () => {
	let q = enqueue(start(songs('a', 'b'), 0, false), songs('b'), 'last')
	const [manual] = upcoming(q)
	q = remove(q, manual!.key)
	assert.deepEqual(ids(q), ['b'])
})

test('spostare fra le sezioni cambia se una voce e\' manuale', () => {
	let q = enqueue(start(songs('a', 'b', 'c'), 0, false), songs('x'), 'last')
	q = move(q, 2, 0) // "c" davanti a "x": entra nella coda manuale
	assert.deepEqual(ids(q), ['c', 'x', 'b'])
	assert.ok(upcoming(q)[0]!.manual)
	q = move(q, 0, 2) // e torna fra la sorgente
	assert.deepEqual(ids(q), ['x', 'b', 'c'])
	assert.ok(!upcoming(q)[2]!.manual)
})

test('fine coda: ci si ferma, o si ricomincia con "ripeti tutto"', () => {
	const q = { ...start(songs('a', 'b'), 1, false) }
	assert.equal(step(q, 1, 'off'), undefined)
	assert.equal(step(q, 1, 'all'), 0)
	assert.equal(step({ ...q, index: 0 }, -1, 'off'), 0)
	assert.equal(step({ ...q, index: 0 }, -1, 'all'), 1)
	assert.deepEqual(ids(clearUpcoming(start(songs('a', 'b', 'c'), 0, false))), [])
})

test('shuffle + play di tutta la lista: non parte per forza dal primo brano', () => {
	const q = startShuffled(songs('a', 'b', 'c', 'd'), () => 0)
	assert.notEqual(q.list[0]!.song.id, 'a')
	assert.equal(q.shuffle, true)
	assert.deepEqual(q.list.map((e) => e.song.id).toSorted(), ['a', 'b', 'c', 'd'])
})

test('Smart Shuffle: un consiglio ogni tre brani, dopo i manuali', () => {
	let q = start(songs('a', 'b', 'c', 'd', 'e', 'f', 'g'), 0, false)
	q = enqueue(q, songs('x'), 'last')
	q = sprinkle(q, songs('s1', 's2', 's3'))
	assert.deepEqual(ids(q), ['x', 'b', 'c', 'd', 's1', 'e', 'f', 'g', 's2'])
	assert.equal(upcoming(q).filter((e) => e.suggested).length, 2)
	// consigli nuovi: i vecchi se ne vanno
	assert.deepEqual(ids(sprinkle(q, songs('t1'))), ['x', 'b', 'c', 'd', 't1', 'e', 'f', 'g'])
})

test('Smart Shuffle: spegnendo lo shuffle i consigli spariscono, quelli tenuti col + restano', () => {
	let q = sprinkle(start(songs('a', 'b', 'c', 'd', 'e', 'f', 'g'), 0, true, () => 0.99), songs('s1', 's2'))
	const s2 = upcoming(q).find((e) => e.song.id === 's2')!
	q = keep(q, s2.key)
	q = setShuffle(q, false)
	assert.equal(current(q)!.song.id, 'a')
	assert.deepEqual(ids(q), ['b', 'c', 'd', 'e', 'f', 'g', 's2'])
})

test('renew cambia la chiave e tiene manuale e consiglio', () => {
	const e = { ...entry({ id: 'a', title: 'a' }, true), suggested: true }
	const r = renew(e)
	assert.notEqual(r.key, e.key)
	assert.equal(r.manual, true)
	assert.equal(r.suggested, true)
})

test('Smart Shuffle: il brano in corso non torna fra i consigli', () => {
	const q = sprinkle(start(songs('a', 'b', 'c', 'd'), 0, false), songs('a', 's1'))
	assert.deepEqual(ids(q), ['b', 'c', 'd', 's1'])
})

test('Autoplay goes after everything, outside the source, without repeats', () => {
	let q = start(songs('a', 'b'), 1, false)
	q = autoplay(q, songs('x', 'b', 'y', 'x'))
	assert.deepEqual(q.list.map((e) => e.song.id), ['a', 'b', 'x', 'y'])
	assert.ok(upcoming(q).every((e) => e.auto))
	assert.deepEqual(q.source.map((e) => e.song.id), ['a', 'b'])
	// "Add to queue" still comes right after the current song, before Autoplay
	q = enqueue(q, songs('m'), 'last')
	assert.deepEqual(upcoming(q).map((e) => e.song.id), ['m', 'x', 'y'])
	// nothing new: the same queue
	assert.equal(autoplay(q, songs('x')), q)
	// a new source drops Autoplay
	assert.ok(!start(songs('c'), 0, false).list.some((e) => e.auto))
})
