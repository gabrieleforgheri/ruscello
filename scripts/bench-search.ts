/* Banco di prova della ricerca, contro Deezer vero: query reali, risposta
 * attesa, posizione massima accettata. Non e' nei test perche' va in rete.
 *
 *   node scripts/bench-search.ts
 *
 * Un caso "playlist" e' una query di genere: deve anche essere riconosciuta
 * come tema. Tutti gli altri nominano qualcosa e non devono esserlo. Il quinto
 * campo `false` marca le query ambigue, dove l'intento non si verifica. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDb } from '../src/db.ts'

process.env.RUSCELLO_SECRET ??= 'x'.repeat(64)
initDb(mkdtempSync(join(tmpdir(), 'ruscello-bench-')))
const { search } = await import('../src/catalog.ts')

type Kind = 'artist' | 'track' | 'album' | 'playlist'
const CASES: [string, Kind, string, number, false?][] = [
	// refusi: spesso la risposta giusta non e' nemmeno fra i risultati di Deezer
	['thazup', 'artist', 'thasup', 0],
	['thasup', 'artist', 'thasup', 0],
	['sfera ebasta', 'artist', 'Sfera Ebbasta', 0],
	['dua lipha', 'artist', 'Dua Lipa', 0],
	['red hot chili peppers', 'artist', 'Red Hot Chili Peppers', 0],
	['red hot chilli pepers', 'artist', 'Red Hot Chili Peppers', 0],
	['beyonce', 'artist', 'Beyonc', 0],
	['metalica', 'artist', 'Metallica', 0],
	['kendric lamar', 'artist', 'Kendrick Lamar', 0],
	['radiohed', 'artist', 'Radiohead', 0],
	['dephe mode', 'artist', 'Depeche Mode', 0],
	['ed shereen', 'artist', 'Ed Sheeran', 0],
	['the wekend', 'artist', 'The Weeknd', 0],
	['calcut', 'artist', 'Calcutta', 1],
	// brani, anche storpiati
	['bohemian rhapsody', 'track', 'Bohemian Rhapsody', 0],
	['boemian rapsody', 'track', 'Bohemian Rhapsody', 0],
	['smells like teen spirit', 'track', 'Smells Like Teen Spirit', 0],
	['smels like tin spirit', 'track', 'Smells Like Teen Spirit', 0],
	['blinding lights', 'track', 'Blinding Lights', 0],
	['shape of you', 'track', 'Shape of You', 0],
	['nuvole bianche', 'track', 'Nuvole Bianche', 0],
	// artista + titolo
	['queen bohemian rhapsody', 'track', 'Bohemian Rhapsody', 0],
	['daft punk one more time', 'track', 'One More Time', 0],
	['lazza cenere', 'track', 'CENERE', 0],
	['nirvana come as you are', 'track', 'Come as You Are', 0],
	// album
	['discovery daft punk', 'album', 'Discovery', 0],
	['dark side of the moon', 'album', 'The Dark Side of the Moon', 0],
	['ok computer', 'album', 'OK Computer', 0],
	['rumours fleetwood mac', 'album', 'Rumours', 0],
	['abbey road', 'album', 'Abbey Road', 0],
	// generi e atmosfere: vince una playlist, non un omonimo
	['fonk', 'playlist', 'phonk', 2],
	['phonk', 'playlist', 'phonk', 2],
	['lo-fi', 'playlist', 'lofi', 3],
	// "Work Out" di J. Cole e "Relax" dei Frankie Goes to Hollywood sono brani
	// famosi con quel titolo esatto; per "drill italiana" su Deezer non c'e'
	// nessuna playlist editoriale (la piu' seguita ha 387 follower)
	['workout', 'playlist', 'workout', 3, false],
	['jazz', 'playlist', 'jazz', 3],
	['reggaeton', 'playlist', 'reggaeton', 3],
	['drill italiana', 'playlist', 'drill', 3, false],
	['relax', 'playlist', 'relax', 3, false]
]

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
let failed = 0
const times: number[] = []
for (const [q, kind, want, maxPos, checkTheme] of CASES) {
	const t0 = Date.now()
	const r = await search(q, { artists: 8, albums: 8, tracks: 10, playlists: 8 })
	const ms = Date.now() - t0
	times.push(ms)
	const list: { name?: string; title?: string; artist?: string }[] =
		kind === 'track' ? r.tracks : kind === 'artist' ? r.artists : kind === 'album' ? r.albums : r.playlists
	const label = (x: (typeof list)[number]) => x.title ?? x.name ?? ''
	const pos = list.findIndex((x) => fold(label(x)).includes(fold(want)))
	const ok = pos >= 0 && pos <= maxPos && (checkTheme === false || r.theme === (kind === 'playlist'))
	if (!ok) failed++
	const top = list[0] ? `${label(list[0])}${list[0].artist ? ` — ${list[0].artist}` : ''}` : '(vuoto)'
	console.log(
		`${ok ? 'OK' : 'KO'}  ${q.padEnd(25)} ${kind.padEnd(8)} pos=${String(pos).padStart(2)} ${r.theme ? 'TEMA' : '    '} ${String(ms).padStart(5)}ms  1°: ${top.slice(0, 60)}`
	)
}
times.sort((a, b) => a - b)
console.log(
	`\n${CASES.length - failed}/${CASES.length} superati · mediana ${times[times.length >> 1]}ms · max ${times.at(-1)}ms`
)
process.exit(failed ? 1 : 0)
