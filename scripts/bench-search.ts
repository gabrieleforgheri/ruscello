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
	['taylor swif', 'artist', 'Taylor Swift', 0],
	['arianna grande', 'artist', 'Ariana Grande', 0],
	['post malon', 'artist', 'Post Malone', 0],
	['travis scot', 'artist', 'Travis Scott', 0],
	['bilie eilish', 'artist', 'Billie Eilish', 0],
	['maneskin', 'artist', 'neskin', 0],
	['rosalia', 'artist', 'ROSAL', 0],
	['geolier', 'artist', 'Geolier', 0],
	['tedua', 'artist', 'Tedua', 0],
	['lazza', 'artist', 'Lazza', 0],
	// brani, anche storpiati
	['bohemian rhapsody', 'track', 'Bohemian Rhapsody \u2014 Queen', 0],
	['boemian rapsody', 'track', 'Bohemian Rhapsody \u2014 Queen', 0],
	['smells like teen spirit', 'track', 'Smells Like Teen Spirit \u2014 Nirvana', 0],
	['smels like tin spirit', 'track', 'Smells Like Teen Spirit \u2014 Nirvana', 0],
	['blinding lights', 'track', 'Blinding Lights \u2014 The Weeknd', 0],
	['shape of you', 'track', 'Shape of You \u2014 Ed Sheeran', 0],
	['hey jude', 'track', 'Hey Jude \u2014 The Beatles', 0],
	['despacito', 'track', 'Despacito \u2014 Luis Fonsi', 0],
	['tran tran', 'track', 'Tran Tran \u2014 Sfera Ebbasta', 0],
	['bella ciao', 'track', 'Bella Ciao', 0],
	// artista + titolo
	['queen bohemian rhapsody', 'track', 'Bohemian Rhapsody', 0],
	['daft punk one more time', 'track', 'One More Time', 0],
	['lazza cenere', 'track', 'CENERE', 0],
	['scuola thasup', 'track', 'scuol4', 0],
	// una lettera persa: Deezer non restituisce nessun brano di thasup, serve l'ancora
	['cuola thasup', 'track', 'scuol4', 2],
	['blanco notti in bianco', 'track', 'Notti in bianco', 0],
	['mahmood soldi', 'track', 'Soldi', 0],
	['maneskin zitti e buoni', 'track', 'ZITTI E BUONI', 0],
	['ultimo pianeti', 'track', 'Pianeti', 0],
	['billie eilish bad guy', 'track', 'bad guy', 0],
	['dua lipa levitating', 'track', 'Levitating', 0],
	['eminem lose yourself', 'track', 'Lose Yourself', 0],
	['eminen without me', 'track', 'Without Me', 0],
	['coldplay yellow', 'track', 'Yellow', 0],
	['vasco rossi albachiara', 'track', 'Albachiara', 0],
	['lucio dalla caruso', 'track', 'Caruso', 0],
	['imagine dragons believer', 'track', 'Believer', 0],
	['sfera ebbasta tran tran', 'track', 'Tran Tran', 0],
	['salmo 90min', 'track', '90MIN', 0],
	['bad bunny titi me pregunto', 'track', 'Me Pregunt', 0],
	['nirvana come as you are', 'track', 'Come as You Are', 0],
	// la ricerca a testo libero di Deezer perde l'originale: "pensare male" dava
	// cinque cover e una versione natalizia dal vivo, "kanye west stronger" otto
	// imitazioni e nemmeno un brano di Kanye West
	['pensare male', 'track', 'Pensare Male \u2014 The Kolors', 0],
	['pensare male elodie', 'track', 'Pensare Male \u2014 The Kolors', 2],
	['the kolors pensare male', 'track', 'Pensare Male \u2014 The Kolors', 0],
	['kanye west stronger', 'track', 'Stronger \u2014 Kanye West', 0],
	['elodie tribale', 'track', 'Tribale \u2014 ELODIE', 0],
	// il `rank` di Deezer misura l'incisione, non chi la firma: senza i follower
	// dell'artista vincevano un omonimo recente, una cover o un pianista ignoto
	['imagine', 'track', 'Imagine \u2014 John Lennon', 0],
	['yesterday', 'track', 'Yesterday \u2014 The Beatles', 0],
	['nuvole bianche', 'track', 'Nuvole Bianche \u2014 Ludovico Einaudi', 0],
	['sinceramente', 'track', 'Sinceramente \u2014 Annalisa', 0],
	['let it be', 'track', 'Let It Be \u2014 The Beatles', 0],
	['hotel california', 'track', 'Hotel California \u2014 Eagles', 0],
	['tuta gold', 'track', 'TUTA GOLD \u2014 Mahmood', 0],
	// a typo of an artist name: Spotify knows it is The Weeknd (12/12/2026)
	['the weekend', 'track', 'Blinding Lights \u2014 The Weeknd', 2],
	// una parola in piu' nel titolo conta: "Mille fois" non e' "MILLE". Since 12/12/2026 Spotify
	// leads (with the Italian VPN): it puts Baglioni's "Mille giorni di te e di me" first, Fedez third
	['mille', 'track', 'MILLE \u2014 Fedez', 2],
	// un verso invece del titolo: Deezer non indicizza i testi
	['hello darkness my old friend', 'track', 'Silence \u2014 Simon & Garfunkel', 0],
	['is this the real life is this just fantasy', 'track', 'Bohemian Rhapsody \u2014 Queen', 0],
	['cause baby you are a firework', 'track', 'Firework \u2014 Katy Perry', 0],
	// l'autore del brano cercato, non una scheda vuota intitolata come il brano
	['bohemian rhapsody', 'artist', 'Queen', 0],
	// album
	['discovery daft punk', 'album', 'Discovery', 0],
	// l'artista cercato, non il disco che contiene una canzone intitolata cosi'
	['santana', 'album', 'Supernatural', 0],
	['dark side of the moon', 'album', 'The Dark Side of the Moon', 0],
	['ok computer', 'album', 'OK Computer', 0],
	['rumours fleetwood mac', 'album', 'Rumours', 0],
	['abbey road', 'album', 'Abbey Road', 0],
	// "Thriller" contiene la traccia omonima: non va scambiato per un singolo
	['thriller michael jackson', 'album', 'Thriller', 0],
	['nevermind nirvana', 'album', 'Nevermind', 0],
	['random access memories', 'album', 'Random Access Memories', 0],
	['the college dropout', 'album', 'The College Dropout', 0],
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
	['techno', 'playlist', 'techno', 3],
	['rap italiano', 'playlist', 'rap', 3],
	['anni 80', 'playlist', '80', 3],
	['k-pop', 'playlist', 'pop', 3],
	['drill italiana', 'playlist', 'drill', 3, false],
	['relax', 'playlist', 'relax', 3, false]
]

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
let failed = 0
const times: number[] = []
for (const [q, kind, want, maxPos, checkTheme] of CASES) {
	// una ricerca fa una decina di chiamate: senza pausa il banco esaurisce la
	// quota di Deezer (~50 ogni 5 secondi) e misura quella, non la ricerca
	await new Promise((r) => setTimeout(r, 1200))
	const t0 = Date.now()
	const r = await search(q, { artists: 8, albums: 8, tracks: 10, playlists: 8 })
	const ms = Date.now() - t0
	times.push(ms)
	const list: { name?: string; title?: string; artist?: string }[] =
		kind === 'track' ? r.tracks : kind === 'artist' ? r.artists : kind === 'album' ? r.albums : r.playlists
	// col nome dell'artista: una cover intitolata come l'originale non conta
	const label = (x: (typeof list)[number]) => `${x.title ?? x.name ?? ''}${x.artist ? ` \u2014 ${x.artist}` : ''}`
	// "Titolo \u2014 Artista": le due parti si cercano separatamente, cosi'
	// un'etichetta di versione ("(Remastered 2010)") non fa fallire il caso
	const wanted = want.split('\u2014').map((part) => fold(part.trim()))
	const pos = list.findIndex((x) => wanted.every((part) => fold(label(x)).includes(part)))
	const ok = pos >= 0 && pos <= maxPos && (checkTheme === false || r.theme === (kind === 'playlist'))
	if (!ok) failed++
	const top = list[0] ? label(list[0]) : '(vuoto)'
	console.log(
		`${ok ? 'OK' : 'KO'}  ${q.padEnd(25)} ${kind.padEnd(8)} pos=${String(pos).padStart(2)} ${r.theme ? 'TEMA' : '    '} ${String(ms).padStart(5)}ms  1°: ${top.slice(0, 60)}`
	)
}
times.sort((a, b) => a - b)
console.log(
	`\n${CASES.length - failed}/${CASES.length} superati · mediana ${times[times.length >> 1]}ms · max ${times.at(-1)}ms`
)
process.exit(failed ? 1 : 0)
