/* Porta lo storico di Maloja negli ascolti di un utente, una volta.
 *
 *   node scripts/import-maloja.ts <malojadb.sqlite> <utente>           # prova, non scrive
 *   node scripts/import-maloja.ts <malojadb.sqlite> <utente> --apply   # scrive
 *
 * Maloja conosce solo artista e titolo, quindi ogni brano va riconosciuto:
 * prima fra quelli che l'utente ha gia' (migrati da Navidrome per ISRC, cioe'
 * gli stessi file che Navidrome mandava a Maloja), poi fra quelli in cache,
 * infine cercando su Deezer. Vale solo se titolo (senza l'etichetta di
 * versione) e almeno un artista coincidono: niente data certa per un brano
 * incerto. Chi non si trova finisce in <malojadb>.scartati.csv, non inventato.
 *
 * I totali di Navidrome sono gia' in `plays`, e da li' in `listens` come
 * ascolti senza data: per ogni brano, gli M ascolti di Maloja prendono il
 * posto di M di quelli, cosi' niente si conta due volte. */
import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { getDb, getUser, initDb, transaction } from '../src/db.ts'
import { norm, baseTitle } from '../src/rank.ts'

const [malojaPath, username] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const apply = process.argv.includes('--apply')
if (!malojaPath || !username) {
	console.error('uso: node scripts/import-maloja.ts <malojadb.sqlite> <utente> [--apply]')
	process.exit(1)
}

initDb(process.env.DATA_DIR ?? './data')
const { search, withArtists, cached } = await import('../src/catalog.ts')
type CTrack = import('../src/catalog.ts').CTrack

const user = getUser(username)
if (!user) throw new Error(`utente ${username} inesistente`)
const db = getDb()
if (db.prepare("SELECT 1 FROM listens WHERE user_id = ? AND source = 'maloja' LIMIT 1").get(user.id))
	throw new Error(`lo storico di Maloja per ${username} e' gia' stato importato`)

/* ---------- Maloja ---------- */

const maloja = new DatabaseSync(malojaPath, { readOnly: true })
const mTracks = maloja.prepare('SELECT id, title FROM tracks').all() as { id: number; title: string }[]
const mArtists = new Map<number, string[]>()
for (const r of maloja
	.prepare('SELECT ta.track_id AS t, a.name AS name FROM trackartists ta JOIN artists a ON a.id = ta.artist_id')
	.all() as { t: number; name: string }[]) {
	// Navidrome mandava i featuring come un nome solo: "Salmo • Sfera Ebbasta"
	const names = r.name.split(/\s*(?:•|,|&|\bfeat\.?|\bft\.?)\s*/i).filter(Boolean)
	mArtists.set(r.t, [...(mArtists.get(r.t) ?? []), ...names])
}
const scrobbles = maloja.prepare('SELECT timestamp, track_id FROM scrobbles ORDER BY timestamp').all() as {
	timestamp: number
	track_id: number
}[]
const plays = new Map<number, number>()
for (const s of scrobbles) plays.set(s.track_id, (plays.get(s.track_id) ?? 0) + 1)

/* ---------- riconoscimento ---------- */

/** Maloja spezza i nomi anche sulle barre: "AC/DC" diventa "AC" e "DC",
 *  "Tyler, The Creator" diventa "Tyler" e "The Creator". Quindi un artista
 *  Deezer combacia se tutte le sue parole stanno fra quelle degli artisti di
 *  Maloja; il titolo, che deve essere identico, tiene fuori gli omonimi. */
const artistNames = (t: CTrack) => [t.artist, ...(t.artists ?? []).map((a) => a.name)].map(norm)
const same = (t: CTrack, title: string, words: Set<string>) =>
	baseTitle(t.title) === baseTitle(title) &&
	artistNames(t).some((a) => a !== '' && a.split(' ').every((w) => words.has(w)))

const owned = new Set(
	(db.prepare("SELECT DISTINCT entity_id AS id FROM plays WHERE user_id = ? AND entity_id LIKE 'tr-%'").all(user.id) as { id: string }[]).map(
		(r) => r.id
	)
)
const known = (db.prepare("SELECT json FROM entities WHERE kind = 'track'").all() as { json: string }[]).map(
	(r) => JSON.parse(r.json) as CTrack
)
const byTitle = new Map<string, CTrack[]>()
for (const t of known) byTitle.set(baseTitle(t.title), [...(byTitle.get(baseTitle(t.title)) ?? []), t])

/** A parita' di titolo e artista: prima quello che l'utente ha gia', poi il
 *  titolo identico (non una versione live), poi il piu' ascoltato. */
const prefer = (title: string) => (a: CTrack, b: CTrack) =>
	Number(owned.has(b.id)) - Number(owned.has(a.id)) ||
	Number(norm(b.title) === norm(title)) - Number(norm(a.title) === norm(title)) ||
	(b.popularity ?? 0) - (a.popularity ?? 0)

const matched = new Map<number, { id: string; how: 'utente' | 'cache' | 'ricerca' }>()
const missed: { title: string; artists: string; plays: number }[] = []
let n = 0
for (const m of mTracks) {
	if (!plays.get(m.id)) continue
	const names = mArtists.get(m.id) ?? []
	const artists = new Set(norm(names.join(' ')).split(' ').filter(Boolean))
	const local = (byTitle.get(baseTitle(m.title)) ?? []).filter((t) => same(t, m.title, artists)).sort(prefer(m.title))[0]
	if (local) {
		matched.set(m.id, { id: local.id, how: owned.has(local.id) ? 'utente' : 'cache' })
		continue
	}
	// l'ordine degli artisti di Maloja e' quello dei tag, non sempre il
	// principale per primo ("De La Soul / Gorillaz"): si prova con ciascuno
	let hit: CTrack | undefined
	for (const artist of [...new Set(names)].slice(0, 3)) {
		const q = `${artist} ${m.title.replace(/[([].*$/, '').trim() || m.title}`
		const found = await search(q, { tracks: 15, artists: 0, albums: 0, playlists: 0 }).catch((e: Error) => {
			console.error(`  ricerca fallita per "${q}": ${e.message}`)
			return undefined
		})
		hit = (await withArtists(found?.tracks ?? [])).filter((t) => same(t, m.title, artists)).sort(prefer(m.title))[0]
		if (hit) break
	}
	if (hit) matched.set(m.id, { id: hit.id, how: 'ricerca' })
	else missed.push({ title: m.title, artists: names.join(' / '), plays: plays.get(m.id)! })
	if (++n % 25 === 0) console.log(`  ${n} ricerche...`)
}

/* ---------- resoconto ---------- */

const events = scrobbles.filter((s) => matched.has(s.track_id))
const perTrack = new Map<string, number>()
for (const s of events) {
	const id = matched.get(s.track_id)!.id
	perTrack.set(id, (perTrack.get(id) ?? 0) + 1)
}
const undated = (id: string) =>
	(db.prepare("SELECT COUNT(*) AS n FROM listens WHERE user_id = ? AND entity_id = ? AND source = 'plays'").get(user.id, id) as { n: number }).n
const replaced = [...perTrack.entries()].reduce((s, [id, m]) => s + Math.min(m, undated(id)), 0)
const how = (h: string) => [...matched.values()].filter((x) => x.how === h).length

console.log(`
Maloja: ${scrobbles.length} ascolti su ${plays.size} brani
  riconosciuti: ${matched.size} brani (${how('utente')} gia' dell'utente, ${how('cache')} in cache, ${how('ricerca')} cercati)
  scartati:     ${missed.length} brani, ${scrobbles.length - events.length} ascolti
Ruscello, ${username}:
  ascolti con data da aggiungere:        ${events.length}
  ascolti senza data che sostituiscono:  ${replaced}
  saldo sul totale:                      ${events.length - replaced >= 0 ? '+' : ''}${events.length - replaced}`)

const reportPath = `${malojaPath}.scartati.csv`
writeFileSync(
	reportPath,
	['ascolti,artisti,titolo', ...missed.sort((a, b) => b.plays - a.plays).map((m) => [m.plays, m.artists, m.title].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n') + '\n'
)
console.log(`  elenco degli scartati: ${reportPath}`)

if (!apply) {
	console.log('\nProva: niente e\' stato scritto. Rilancia con --apply.')
	process.exit(0)
}

transaction(() => {
	const insert = db.prepare("INSERT INTO listens (user_id, entity_id, at, client, source) VALUES (?, ?, ?, 'Navidrome', 'maloja')")
	for (const s of events) insert.run(user.id, matched.get(s.track_id)!.id, s.timestamp * 1000)
	const drop = db.prepare(
		"DELETE FROM listens WHERE id IN (SELECT id FROM listens WHERE user_id = ? AND entity_id = ? AND source = 'plays' LIMIT ?)"
	)
	for (const [id, m] of perTrack) drop.run(user.id, id, m)
})

// le classifiche artisti contano i featuring: servono tutti gli artisti di
// ogni brano ascoltato, di tutti gli utenti (withArtists fa 1 chiamata ogni 100)
const without = (db.prepare('SELECT DISTINCT entity_id AS id FROM listens').all() as { id: string }[])
	.map((r) => cached<CTrack>(r.id, true))
	.filter((t): t is CTrack => !!t && !t.artists)
await withArtists(without)
console.log(`\nScritto. Artisti completati per ${without.length} brani.`)
