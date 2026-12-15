/** Tutto quello che si puo' regolare senza toccare il codice. Il pannello
 *  costruisce le Impostazioni da questa lista, una sottosezione per `section`
 *  e un riquadro per `group`: un parametro nuovo e' una riga qui e un
 *  `param(...)` dove serve. I predefiniti sono i valori tarati finora
 *  (per la ricerca: `npm run bench:search` dopo ogni ritocco). */

export type Param = {
	key: string
	section: string
	group: string
	label: string
	help?: string
	default: string
	/** Numeri se non dice altro: validati contro min/max al salvataggio. */
	kind?: 'number' | 'text' | 'select'
	options?: [string, string][]
	min?: number
	max?: number
	step?: number
	/** Per i testi: il valore deve corrispondere per intero (RegExp, come stringa). */
	pattern?: string
	patternHelp?: string
}

export const SECTIONS: [string, string][] = [
	['generale', 'Generale'],
	['qualita', 'Qualità'],
	['ascolti', 'Ascolti'],
	['cache', 'Cache'],
	['ricerca', 'Ricerca'],
	['statistiche', 'Statistiche'],
	['testi', 'Testi'],
	['avvisi', 'Avvisi'],
	['rete', 'Rete'],
	['spotify', 'Spotify'],
	['consigli', 'Consigli'],
	['aspetto', 'Aspetto']
]

const n = (p: Omit<Param, 'default'> & { default: number }): Param => ({ ...p, default: String(p.default) })
const share = { min: 0, max: 1, step: 0.01 }

export const PARAMS: Param[] = [
	/* ---------- aspetto (brand.ts): empty = from the SSO, else Ruscello's own ---------- */
	{ key: 'brandName', section: 'aspetto', group: 'Dashboard', label: 'Nome', default: '', kind: 'text', help: "Vuoto: il nome dell'SSO collegato, altrimenti Ruscello." },
	{ key: 'brandLogoUrl', section: 'aspetto', group: 'Dashboard', label: 'Logo (URL https)', default: '', kind: 'text', pattern: '(https://\\S+)?', patternHelp: 'un indirizzo https, o vuoto', help: "Vuoto: il logo dell'SSO, altrimenti l'icona di Ruscello." },
	{ key: 'brandAccent', section: 'aspetto', group: 'Dashboard', label: 'Colore principale', default: '', kind: 'text', pattern: '(#[0-9a-fA-F]{6})?', patternHelp: 'un colore come #0e9f8e, o vuoto', help: "Vuoto: il colore dell'SSO, altrimenti il verde acqua di Ruscello." },
	{ key: 'brandHomeUrl', section: 'aspetto', group: 'Dashboard', label: 'Link in alto a destra (URL)', default: '', kind: 'text', pattern: '(https?://\\S+)?', patternHelp: 'un indirizzo http(s), o vuoto', help: "Vuoto: il dominio dell'SSO (id.esempio.it → esempio.it); senza SSO nessun link." },
	/* ---------- generale ---------- */
	{ key: 'serverName', section: 'generale', group: 'Server', label: 'Nome del server', default: 'Ruscello', kind: 'text' },
	{
		key: 'accountStrategy', section: 'generale', group: 'Server', label: 'Uso degli account del catalogo', default: 'round-robin', kind: 'select',
		options: [['round-robin', 'Round robin'], ['first-available', 'Sempre il primo disponibile']]
	},
	{
		key: 'language', section: 'generale', group: 'Server', label: 'Lingua dei generi', kind: 'text', default: 'it',
		help: 'Accept-Language verso il catalogo: decide la lingua dei nomi dei generi.'
	},
	{
		key: 'ignoredArticles', section: 'generale', group: 'Server', label: 'Articoli ignorati nell\'indice artisti', kind: 'text',
		default: 'The El La Los Las Le Les Il Lo I Gli', help: 'Separati da spazi: i client ordinano "The Beatles" sotto la B.'
	},
	n({
		key: 'adminSessionHours', section: 'generale', group: 'Amministrazione', label: 'Durata della sessione admin (ore)',
		default: 12, min: 0.25, step: 0.25, help: 'Vale per i login fatti da qui in poi.'
	}),
	n({
		key: 'webSessionDays', section: 'generale', group: 'Server', label: 'Durata della sessione del player nel browser (giorni)',
		default: 30, min: 1, step: 1, help: 'Dopo il login con yrb4g.com. Vale per i login fatti da qui in poi.'
	}),

	/* ---------- qualita' ---------- */
	{
		key: 'preferredQuality', section: 'qualita', group: 'Qualità', label: 'Qualità predefinita', default: 'mp3_320', kind: 'select',
		options: [['mp3_320', 'MP3 320 kbps — ~11 MB a brano'], ['flac', 'FLAC senza perdita — ~37 MB a brano'], ['mp3_128', 'MP3 128 kbps — ~4,6 MB a brano']],
		help: 'I client che hanno un\'impostazione di qualità la mandano a ogni riproduzione con format e maxBitRate, e viene rispettata: raw o nessun limite danno il FLAC, un tetto a 320 dà MP3 320, sotto dà MP3 128. Questa vale per chi non chiede niente.'
	},

	/* ---------- ascolti ---------- */
	n({
		key: 'scrobbleAfterPercent', section: 'ascolti', group: 'Quando un brano conta', label: 'Dopo questa parte del brano (%)',
		default: 50, min: 0, max: 100, help: 'Vale la prima soglia raggiunta fra questa e i minuti, pause escluse, uguale per ogni client: lo scrobble dei client non conta.'
	}),
	n({ key: 'scrobbleAfterMinutes', section: 'ascolti', group: 'Quando un brano conta', label: '…o dopo questi minuti', default: 4, min: 0, step: 0.5 }),
	n({
		key: 'pauseMaxMinutes', section: 'ascolti', group: 'Brano in corso', label: 'Pausa massima (minuti)', default: 30, min: 1,
		help: 'Oltre, il brano si chiude e conta quello che ha suonato fin lì.'
	}),
	n({
		key: 'graceSeconds', section: 'ascolti', group: 'Brano in corso', label: 'Margine a fine brano (secondi)', default: 30, min: 0,
		help: 'Quanto un brano resta "in ascolto ora" dopo la sua durata, per i client che non dicono quando finisce.'
	}),
	n({
		key: 'fallbackDurationSeconds', section: 'ascolti', group: 'Brano in corso', label: 'Durata presunta se il catalogo non la dà (secondi)', default: 240, min: 1
	}),
	n({
		key: 'heardMax', section: 'ascolti', group: 'Brano in corso', label: 'Stream ricordati per utente', default: 10, min: 1,
		help: 'Da questi si sanno qualità e IP del brano che poi viene annunciato.'
	}),

	/* ---------- cache ---------- */
	n({ key: 'cacheMaxMb', section: 'cache', group: 'Audio', label: 'Tetto della cache audio (MB)', default: 2048, min: 50 }),
	n({ key: 'cacheTtlMinutes', section: 'cache', group: 'Audio', label: 'Scadenza (minuti, 0 = nessuna)', default: 0, min: 0 }),
	n({
		key: 'warmAhead', section: 'cache', group: 'Audio', label: 'Brani successivi preparati in anticipo (yG Music)', default: 3, min: 0, max: 10,
		help: 'A ogni brano che parte yG Music chiede al server i successivi: li scarica dal catalogo in cache, e uno skip parte subito invece di aspettare il catalogo (0,3–1,5 s). 0 = spento.'
	}),
	n({ key: 'cacheSweepSeconds', section: 'cache', group: 'Audio', label: 'Controllo di tetto e scadenza ogni (secondi)', default: 60, min: 5 }),
	n({
		key: 'metadataTtlDays', section: 'cache', group: 'Metadati', label: 'Metadati freschi per (giorni)', default: 7, min: 0,
		help: 'Titoli, durate e generi salvati: oltre si richiedono al catalogo.'
	}),
	n({
		key: 'entitiesKeepDays', section: 'cache', group: 'Metadati', label: 'Togli dal catalogo salvato ciò che nessuno usa da (giorni)', default: 60, min: 0,
		help: 'Brani, album e artisti visti in una ricerca o in una pagina e mai usati: oltre questi giorni si tolgono, una volta al giorno, e se servono si richiedono. Ascolti, preferiti, playlist, code e classifiche non si toccano. 0 = non togliere mai niente.'
	}),
	n({
		key: 'deezerMemoMinutes', section: 'cache', group: 'Metadati', label: 'Memoria delle ricerche del catalogo (minuti)', default: 10, min: 0,
		help: 'Chi scrive lettera per lettera rifà le stesse chiamate a pochi secondi di distanza.'
	}),
	n({
		key: 'deezerMemoHours', section: 'cache', group: 'Metadati', label: 'Memoria delle altre risposte del catalogo (ore)', default: 6, min: 0,
		help: 'Album, artisti, playlist, classifiche: cambiano di rado e restano anche dopo un riavvio. Meno chiamate, ma un disco appena uscito può comparire con qualche ora di ritardo.'
	}),
	n({ key: 'deezerMemoMax', section: 'cache', group: 'Metadati', label: 'Risposte del catalogo in memoria', default: 1000, min: 0 }),
	n({
		key: 'deezerMemoDiskMax', section: 'cache', group: 'Metadati', label: 'Risposte del catalogo salvate su disco', default: 5000, min: 0,
		help: 'Tetto della memoria in ore: oltre si tolgono le più vecchie. Una playlist intera pesa fino a 400 KB.'
	}),
	n({ key: 'lyricsMemoMinutes', section: 'cache', group: 'Metadati', label: 'Memoria dei testi (minuti)', default: 60, min: 0 }),
	n({ key: 'lyricsMemoMax', section: 'cache', group: 'Metadati', label: 'Testi in memoria', default: 500, min: 0 }),

	/* ---------- ricerca ---------- */
	n({ key: 'searchLimit', section: 'ricerca', group: 'Risultati', label: 'Brani per ricerca', default: 40, min: 5, max: 100 }),
	n({ key: 'searchArtistCount', section: 'ricerca', group: 'Risultati', label: 'Artisti per ricerca', default: 20, min: 0, max: 100 }),
	n({ key: 'searchAlbumCount', section: 'ricerca', group: 'Risultati', label: 'Album per ricerca', default: 20, min: 0, max: 100 }),
	n({
		key: 'textWeight', section: 'ricerca', group: 'Punteggio', label: 'Peso del testo sulla popolarità', default: 0.7, ...share,
		help: 'Il resto è popolarità: 0,7 vuol dire 70% corrispondenza, 30% ascolti.'
	}),
	n({ key: 'artistMatchWeight', section: 'ricerca', group: 'Punteggio', label: 'Valore di una query che nomina solo l\'artista', default: 0.85, ...share }),
	n({ key: 'sameWord', section: 'ricerca', group: 'Punteggio', label: 'Somiglianza minima fra due parole', default: 0.72, ...share, help: 'Sotto, sono due parole diverse e non una sbagliata.' }),
	n({ key: 'extraWordsFloor', section: 'ricerca', group: 'Punteggio', label: 'Freno per le parole in più', default: 0.7, ...share, help: 'Quanto resta a un titolo fatto tutto di parole che la query non dice.' }),
	n({ key: 'minCoverage', section: 'ricerca', group: 'Punteggio', label: 'Parole della query da ritrovare', default: 0.66, ...share }),
	n({ key: 'creditListPenalty', section: 'ricerca', group: 'Punteggio', label: 'Valore di un "artista" che è un elenco di nomi', default: 0.5, ...share }),
	n({ key: 'evidenceFloor', section: 'ricerca', group: 'Punteggio', label: 'Indizio minimo da una traccia lontana', default: 0.65, ...share, help: 'Quanto conta per artisti e album stare dietro a una traccia in fondo ai risultati.' }),
	n({ key: 'evidenceDepth', section: 'ricerca', group: 'Punteggio', label: 'Posizione in cui l\'indizio tocca il minimo', default: 20, min: 1 }),
	n({ key: 'secondHand', section: 'ricerca', group: 'Punteggio', label: 'Valore di un artista o album trovato tramite un brano', default: 0.85, ...share }),
	n({ key: 'strongName', section: 'ricerca', group: 'Nome o tema', label: 'Forza oltre cui il nome ha già vinto', default: 0.72, ...share, help: 'Sopra, nessun tema (genere, atmosfera) da verificare con le playlist.' }),
	n({ key: 'weakName', section: 'ricerca', group: 'Nome o tema', label: 'Somiglianza sotto cui si riprova in fuzzy', default: 0.55, ...share, help: 'Nessuno si chiama come la query: quasi sempre è un refuso.' }),
	n({ key: 'phraseMinText', section: 'ricerca', group: 'Nome o tema', label: 'Somiglianza minima per cercare il titolo esatto', default: 0.5, ...share }),
	n({ key: 'deezerTrusted', section: 'ricerca', group: 'Nome o tema', label: 'Primi risultati del catalogo di cui fidarsi', default: 3, min: 0 }),
	n({ key: 'deezerTrustedText', section: 'ricerca', group: 'Nome o tema', label: 'Valore testuale minimo dei primi del catalogo', default: 0.5, ...share }),
	n({ key: 'trackPopCeiling', section: 'ricerca', group: 'Popolarità', label: 'Rank di un brano al massimo', default: 1e6, min: 1 }),
	n({ key: 'artistPopCeiling', section: 'ricerca', group: 'Popolarità', label: 'Fan di un artista al massimo', default: 2e7, min: 1 }),
	n({ key: 'playlistPopCeiling', section: 'ricerca', group: 'Popolarità', label: 'Fan di una playlist al massimo', default: 1e6, min: 1 }),
	n({ key: 'artistMinFans', section: 'ricerca', group: 'Popolarità', label: 'Fan sotto cui un artista è solo una voce d\'indice', default: 10_000, min: 0 }),
	n({ key: 'themeMinFans', section: 'ricerca', group: 'Popolarità', label: 'Fan minimi di una playlist di genere', default: 5_000, min: 0 }),
	n({ key: 'anchorMinFans', section: 'ricerca', group: 'Popolarità', label: 'Fan minimi di un artista nominato nella query', default: 5_000, min: 0 }),
	n({ key: 'unknownFans', section: 'ricerca', group: 'Popolarità', label: 'Seguito presunto di un artista non verificato', default: 0.75, ...share }),
	n({ key: 'fansFloor', section: 'ricerca', group: 'Popolarità', label: 'Seguito minimo, anche con pochissimi fan', default: 0.2, ...share }),
	n({ key: 'playlistProbes', section: 'ricerca', group: 'Chiamate in più al catalogo', label: 'Playlist aperte per contarne i fan', default: 6, min: 0 }),
	n({ key: 'completeArtists', section: 'ricerca', group: 'Chiamate in più al catalogo', label: 'Artisti completati col numero di album', default: 8, min: 0 }),
	n({ key: 'fansDepth', section: 'ricerca', group: 'Chiamate in più al catalogo', label: 'Brani di cui si verificano gli autori', default: 12, min: 0 }),
	n({ key: 'fansCalls', section: 'ricerca', group: 'Chiamate in più al catalogo', label: 'Autori chiesti al catalogo per ricerca', default: 8, min: 0 }),
	n({
		key: 'searchTypingMs', section: 'ricerca', group: 'Chiamate in più al catalogo', label: 'Attesa di yG Music dopo l\'ultimo tasto (ms)', default: 400, min: 0, max: 2000,
		help: 'Ogni parola scritta a metà che parte è una ricerca intera, fino a una ventina di chiamate al catalogo. Più alta: meno chiamate, risultati un attimo dopo.'
	}),
	n({ key: 'lyricWords', section: 'ricerca', group: 'Ricerca per verso', label: 'Parole minime perché sia un verso', default: 5, min: 1 }),
	n({ key: 'lyricWeak', section: 'ricerca', group: 'Ricerca per verso', label: 'Punteggio sotto cui si prova col verso', default: 0.8, ...share }),
	n({ key: 'lyricProbeTimeoutMs', section: 'ricerca', group: 'Ricerca per verso', label: 'Attesa massima del catalogo Apple (ms)', default: 2500, min: 100 }),

	/* ---------- statistiche ---------- */
	{
		key: 'wrapped', section: 'statistiche', group: 'Wrapped', label: 'Wrapped in yG Music', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']],
		help: "L'anno in ascolti, come Spotify: in Home e a tutto schermo nel periodo qui sotto."
	},
	{ key: 'wrappedCutoff', section: 'statistiche', group: 'Wrapped', label: 'Ascolti contati fino al (MM-GG)', default: '11-15', kind: 'text', pattern: '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$', patternHelp: 'mese-giorno, es. 11-15', help: 'Dal 1 gennaio. Spotify si ferma a metà novembre.' },
	{ key: 'wrappedShowFrom', section: 'statistiche', group: 'Wrapped', label: 'Visibile dal (MM-GG)', default: '12-01', kind: 'text', pattern: '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$', patternHelp: 'mese-giorno, es. 12-01' },
	{ key: 'wrappedShowUntil', section: 'statistiche', group: 'Wrapped', label: "Visibile fino al (MM-GG, anche dell'anno dopo)", default: '01-31', kind: 'text', pattern: '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$', patternHelp: 'mese-giorno, es. 01-31', help: "Una data prima dell'inizio vale per l'anno dopo: a gennaio si vede ancora il Wrapped dell'anno prima." },
	n({ key: 'wrappedMinListens', section: 'statistiche', group: 'Wrapped', label: 'Ascolti minimi per avere il Wrapped', default: 100, min: 1, help: 'Ascolti con data nel periodo. Chi ne ha meno non vede niente.' }),
	n({ key: 'wrappedGenreArtists', section: 'statistiche', group: 'Wrapped', label: 'Artisti di cui chiedere i generi a Spotify', default: 100, min: 0, max: 500, help: 'I più ascoltati, la prima volta che si costruisce il Wrapped: ognuno costa fino a due domande a MusicBrainz (una al secondo) se non è già noto.' }),
	n({ key: 'wrappedAgeOffset', section: 'statistiche', group: 'Wrapped', label: "Età d'ascolto: anni che si avevano quando usciva la musica", default: 14, min: 0, max: 40, help: "Età = anno - anno d'uscita mediano dei minuti ascoltati + questo numero." }),
	n({ key: 'wrappedStorySeconds', section: 'statistiche', group: 'Wrapped', label: 'Durata di una storia (secondi)', default: 10, min: 3, max: 60, help: 'Poi la barra in basso è piena e arriva la storia dopo. Alcune durano un po\' di più o di meno (i minuti 1,3×, le frasi di passaggio 0,8×).' }),
	n({ key: 'wrappedFanMinUsers', section: 'statistiche', group: 'Wrapped', label: '«Top N% dei fan»: ascoltatori minimi dell\'artista', default: 10, min: 2, help: 'Con meno utenti che hanno ascoltato l\'artista si dice solo «il suo fan n.1» a chi lo è: una percentuale su pochi rivelerebbe gli ascolti degli altri.' }),
	n({ key: 'wrappedMarried', section: 'statistiche', group: 'Wrapped', label: 'Stato «Matrimonio»: quota di giorni con lo stesso artista in testa', default: 0.25, ...share, help: 'Gli stati si provano in questo ordine; il primo che vale vince, altrimenti «Storia seria».' }),
	n({ key: 'wrappedSituationship', section: 'statistiche', group: 'Wrapped', label: 'Stato «Situationship»: quota di ascolti sui 20 brani top', default: 0.35, ...share }),
	n({ key: 'wrappedSerial', section: 'statistiche', group: 'Wrapped', label: "Stato «Cuore seriale»: quota di mesi in cui cambia l'artista n.1", default: 0.7, ...share }),
	n({ key: 'wrappedSingle', section: 'statistiche', group: 'Wrapped', label: 'Stato «Single e in giro»: quota di brani ascoltati una volta sola', default: 0.6, ...share }),
	n({ key: 'wrappedComplicated', section: 'statistiche', group: 'Wrapped', label: 'Stato «È complicato»: generi diversi almeno', default: 60, min: 1 }),
	n({ key: 'statsTop', section: 'statistiche', group: 'Classifiche', label: 'Voci nelle classifiche (brani, artisti, album)', default: 25, min: 1, max: 500 }),
	n({ key: 'statsNumberOneWeeks', section: 'statistiche', group: 'Classifiche', label: 'Settimane di n.1 mostrate', default: 26, min: 0, max: 520 }),
	n({ key: 'statsNumberOneMonths', section: 'statistiche', group: 'Classifiche', label: 'Mesi di n.1 mostrati', default: 24, min: 0, max: 240 }),
	n({ key: 'statsRecent', section: 'statistiche', group: 'Elenchi', label: 'Ultimi ascolti mostrati', default: 50, min: 1, max: 1000 }),
	n({ key: 'historyMax', section: 'statistiche', group: 'Elenchi', label: 'Brani in «Ascoltati di recente» di yG Music', default: 200, min: 10, max: 2000 }),
	n({ key: 'statsMilestones', section: 'statistiche', group: 'Elenchi', label: 'Traguardi mostrati', default: 30, min: 0, max: 500 }),
	n({
		key: 'statsAffinityArtists', section: 'statistiche', group: 'Elenchi', label: 'Artisti confrontati per l\'affinità', default: 50, min: 1, max: 1000,
		help: 'L\'affinità fra due utenti è la quota di artisti in comune fra i loro più ascoltati.'
	}),
	n({ key: 'statsEntityAlbums', section: 'statistiche', group: 'Pagina di un artista o album', label: 'Album dell\'artista', default: 12, min: 0, max: 200 }),
	n({ key: 'statsEntityRecent', section: 'statistiche', group: 'Pagina di un artista o album', label: 'Ultimi ascolti', default: 20, min: 1, max: 1000 }),

	{
		key: 'spotifySearch', section: 'ricerca', group: 'Spotify', label: 'Ordine dei risultati da Spotify', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']],
		help: 'I brani nell\'ordine della ricerca di Spotify, abbinati al catalogo; poi i nostri. Solo con la VPN italiana (dalla Germania Spotify risponde per il mercato tedesco). Non per generi e atmosfere.'
	},
	n({ key: 'spotifySearchTimeoutMs', section: 'ricerca', group: 'Spotify', label: 'Attesa massima di Spotify (ms)', default: 1500, min: 100, help: 'Corre insieme alla ricerca sul catalogo; oltre, la ricerca resta quella del catalogo.' }),
	n({ key: 'spotifySearchFetch', section: 'ricerca', group: 'Spotify', label: 'Brani di Spotify cercati apposta sul catalogo', default: 5, min: 0, max: 10, step: 1, help: 'Quando la nostra ricerca non li ha trovati: una chiamata al catalogo ciascuno.' }),

	/* ---------- testi ---------- */
	n({ key: 'lrclibTimeoutMs', section: 'testi', group: 'LRCLIB', label: 'Attesa massima (ms)', default: 4000, min: 100 }),
	n({ key: 'lyricsDriftSeconds', section: 'testi', group: 'LRCLIB', label: 'Differenza di durata ammessa (secondi)', default: 4, min: 0, help: 'Oltre, è un\'altra incisione e i tempi vanno alla deriva. Vale anche per lrcmux.' }),
	n({ key: 'wordLyricsWaitMs', section: 'testi', group: 'Parola per parola', label: 'Attesa prima di rispondere (ms)', default: 1500, min: 0, help: 'Oltre, si risponde col testo riga per riga e le parole arrivano dopo, quando le fonti rispondono.' }),
	n({ key: 'wordLyricsTimeoutMs', section: 'testi', group: 'Parola per parola', label: 'Attesa massima delle fonti (ms)', default: 15000, min: 100, help: 'Per il catalogo (solo account premium) e per lrcmux, che la prima volta che vede un brano ci mette circa 9 secondi.' }),
	n({ key: 'wordLyricsMaxOffsetMs', section: 'testi', group: 'Parola per parola', label: 'Scarto massimo dalle righe (ms)', default: 1500, min: 100, help: 'Le parole devono iniziare dove le righe sincronizzate del catalogo dicono (scarto mediano). Oltre sono di un\'altra registrazione o spostate, e si usa la fonte successiva o il testo riga per riga. Il catalogo dava Yellow dei Coldplay 55 s in ritardo.' }),
	n({ key: 'wordLyricsRetryMs', section: 'testi', group: 'Parola per parola', label: 'yG Music richiede il testo dopo (ms)', default: 11000, min: 1000, help: 'Una volta sola, se aveva ricevuto il testo riga per riga, per prendere le parole arrivate nel frattempo.' }),
	{
		key: 'lrcmux', section: 'testi', group: 'Parola per parola', label: 'Chiedi a lrcmux.dev', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']],
		help: 'Aggregatore pubblico (il catalogo, KuGou), dopo il catalogo. Vede quali brani si ascoltano, come LRCLIB.'
	},

	/* ---------- avvisi ---------- */
	{
		key: 'trialNoticeDays', section: 'avvisi', group: 'Prova gratuita del catalogo', label: 'Promemoria: giorni prima della fine', kind: 'text',
		default: '3,1,0', pattern: '\\s*(\\d+\\s*(,\\s*\\d+\\s*)*)?', patternHelp: 'numeri separati da virgole',
		help: 'Separati da virgole; 0 = il giorno stesso. Vuoto = nessun promemoria.'
	},
	n({ key: 'trialNoticeHour', section: 'avvisi', group: 'Prova gratuita del catalogo', label: 'Ora dei promemoria (fuso di Roma)', default: 8, min: 0, max: 23, step: 1 }),
	{
		key: 'noticeOnAdd', section: 'avvisi', group: 'Prova gratuita del catalogo', label: 'Mail appena si aggiunge un ARL', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']]
	},
	{
		key: 'ownerEmail', section: 'avvisi', group: 'Destinatari', label: 'Copia di tutti gli avvisi a', kind: 'text', default: '',
		pattern: '([^\\s@,]+@[^\\s@,]+\\.[^\\s@,]+)?', patternHelp: 'un indirizzo email, o vuoto',
		help: 'Oltre a chi ha aggiunto l\'account: prova in scadenza, ARL che non va più, account non più premium. Le mail partono da SMTP_FROM.'
	},

	/* ---------- rete ---------- */
	n({ key: 'artistPopularReleases', section: 'rete', group: 'API del catalogo', label: 'Popolari di un artista senza classifica: uscite lette', default: 10, min: 1, max: 30 }),
	n({ key: 'deezerConcurrency', section: 'rete', group: 'API del catalogo', label: 'Chiamate contemporanee', default: 8, min: 1, help: 'Il catalogo concede circa 50 richieste ogni 5 secondi per IP.' }),
	n({ key: 'deezerBackgroundGapMs', section: 'rete', group: 'API del catalogo', label: 'Pausa tra le richieste in sottofondo (ms)', default: 1000, min: 200, max: 10000, help: 'Il riconoscimento degli artisti parte solo quando nessuno usa il catalogo da 5 secondi, così non rallenta la ricerca.' }),
	n({ key: 'deezerRetries', section: 'rete', group: 'API del catalogo', label: 'Tentativi quando il catalogo dice "quota"', default: 3, min: 1 }),
	n({ key: 'deezerRetryDelayMs', section: 'rete', group: 'API del catalogo', label: 'Attesa fra i tentativi (ms, cresce a ogni tentativo)', default: 1500, min: 0 }),
	n({
		key: 'outgoingTimeoutSeconds', section: 'rete', group: 'API del catalogo', label: 'Attesa massima di una risposta (secondi)', default: 20, min: 5, max: 300,
		help: 'Vale per tutte le richieste in uscita, audio compreso: se il servizio (o la VPN) non manda niente per questo tempo, la richiesta si chiude con un errore invece di restare appesa.'
	}),
	n({
		key: 'exitCheckMinutes', section: 'rete', group: 'Uscita verso il catalogo', label: 'Controllo del blocco ogni (minuti)', default: 5, min: 1,
		help: 'Con la VPN o DEEZER_PROXY: quanto spesso si ricontrolla l\'uscita (ordine: VPN, diretta, casa), per tornare alla VPN appena risponde.'
	}),
	n({
		key: 'exitRecheckSeconds', section: 'rete', group: 'Uscita verso il catalogo', label: 'Controllo dopo un errore, al massimo ogni (secondi)', default: 30, min: 5
	}),
	n({
		key: 'vpnRotateMinutes', section: 'rete', group: 'Uscita verso il catalogo', label: 'Fra due cambi di server VPN almeno (minuti)', default: 2, min: 1,
		help: 'Quando il catalogo blocca l\'IP della VPN si passa a un altro server. Nel frattempo si esce diretti o da casa.'
	}),
	n({ key: 'vpnRotatePerHour', section: 'rete', group: 'Uscita verso il catalogo', label: 'Cambi di server VPN al massimo all\'ora', default: 6, min: 0, help: '0 = mai cambiare server.' }),
	n({
		key: 'vpnReconnectSeconds', section: 'rete', group: 'Uscita verso il catalogo', label: 'Attesa del nuovo server VPN (secondi)', default: 30, min: 5,
		help: 'Dopo un cambio di server, quanto si aspetta che il tunnel risponda prima di provare le altre uscite.'
	}),

	/* ---------- spotify ---------- */
	{
		key: 'spotifyArtistPhotos', section: 'spotify', group: 'Foto', label: 'Foto degli artisti da Spotify', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']],
		help: 'La foto profilo di Spotify al posto di quella del catalogo, ovunque (anche nei client Subsonic). Un artista mai visto si cerca in sottofondo: la prima volta si vede ancora il catalogo.'
	},
	{
		key: 'spotifyNameMatch', section: 'spotify', group: 'Foto', label: 'Se MusicBrainz non lo conosce, riconosci l\'artista dai suoi brani', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']],
		help: 'Si cercano su Spotify le stesse registrazioni (ISRC) e si accetta l\'artista con lo stesso nome che le firma; se non ce n\'è uno solo resta la foto del catalogo.'
	},
	{
		key: 'spotifyCoverFallback', section: 'spotify', group: 'Foto', label: 'Copertina Spotify quando il catalogo non ne ha', default: 'si', kind: 'select',
		options: [['si', 'Sì'], ['no', 'No']]
	},
	n({ key: 'spotifyLookupsPerHour', section: 'spotify', group: 'Foto', label: 'Artisti cercati in sottofondo al massimo all\'ora', default: 600, min: 0, max: 3600, help: '0 = nessuna ricerca in sottofondo.' }),
	n({ key: 'spotifyProofReleases', section: 'spotify', group: 'Foto', label: 'Uscite confrontate per riconoscere un artista', default: 3, min: 1, max: 10 }),
	n({ key: 'spotifyRechecksPerHour', section: 'spotify', group: 'Foto', label: 'Abbinamenti vecchi ricontrollati al massimo all\'ora', default: 300, min: 0, max: 3600, help: 'Quelli fatti solo per nome: la foto resta finché non sono ricontrollati. 0 = mai.' }),
	n({ key: 'spotifyRecheckDays', section: 'spotify', group: 'Foto', label: 'Artista senza foto Spotify: riprova dopo (giorni)', default: 1, min: 1, max: 30 }),
	{
		key: 'topCharts', section: 'spotify', group: 'Classifiche', label: 'Classifiche Top 50: paese = id della playlist di Spotify', kind: 'text',
		default: 'global=37i9dQZEVXbMDoHDwVN2tF, it=37i9dQZEVXbIQnj7RRhdSX, us=37i9dQZEVXbLRQDuF5jeBp, gb=37i9dQZEVXbLnolsZ8PSNw, es=37i9dQZEVXbNFJfN1Vw8d9, fr=37i9dQZEVXbIPWwFssbupI, de=37i9dQZEVXbJiZcmkrIHGU, ar=37i9dQZEVXbMMy2roB9myp, at=37i9dQZEVXbKNHh6NIXu36, au=37i9dQZEVXbJPcfkRz0wJ0, be=37i9dQZEVXbJNSeeHswcKB, bg=37i9dQZEVXbNfM2w2mq1B8, bo=37i9dQZEVXbJqfMFK4d691, br=37i9dQZEVXbMXbN3EUUhlg, by=37i9dQZEVXbIYfjSLbWr4V, ca=37i9dQZEVXbKj23U1GF4IR, cl=37i9dQZEVXbL0GavIqMTeb, co=37i9dQZEVXbOa2lmxNORXQ, cr=37i9dQZEVXbMZAjGMynsQX, cz=37i9dQZEVXbIP3c3fqVrJY, dk=37i9dQZEVXbL3J0k32lWnN, do=37i9dQZEVXbKAbrMR8uuf7, ec=37i9dQZEVXbJlM6nvL1nD1, ee=37i9dQZEVXbLesry2Qw2xS, eg=37i9dQZEVXbLn7RQmT5Xv2, fi=37i9dQZEVXbMxcczTSoGwZ, gr=37i9dQZEVXbJqdarpmTJDL, gt=37i9dQZEVXbLy5tBFyQvd4, hk=37i9dQZEVXbLwpL8TjsxOG, hn=37i9dQZEVXbJp9wcIM9Eo5, hu=37i9dQZEVXbNHwMxAkvmF8, id=37i9dQZEVXbObFQZ3JLcXt, ie=37i9dQZEVXbKM896FDX8L1, il=37i9dQZEVXbJ6IpvItkve3, in=37i9dQZEVXbLZ52XmnySJg, is=37i9dQZEVXbKMzVsSGQ49S, jp=37i9dQZEVXbKXQ4mDTEBXq, kz=37i9dQZEVXbM472oKPNKzS, lt=37i9dQZEVXbMx56Rdq5lwc, lu=37i9dQZEVXbKGcyg6TFGx6, lv=37i9dQZEVXbJWuzDrTxbKS, ma=37i9dQZEVXbJU9eQpX8gPT, mx=37i9dQZEVXbO3qyFxbkOE1, my=37i9dQZEVXbJlfUljuZExa, ng=37i9dQZEVXbKY7jLzlJ11V, ni=37i9dQZEVXbISk8kxnzfCq, nl=37i9dQZEVXbKCF6dqVpDkS, no=37i9dQZEVXbJvfa0Yxg7E7, nz=37i9dQZEVXbM8SIrkERIYl, pa=37i9dQZEVXbKypXHVwk1f0, pk=37i9dQZEVXbJkgIdfsJyTw, py=37i9dQZEVXbNOUPGj7tW6T, se=37i9dQZEVXbLoATJ81JYXz, sv=37i9dQZEVXbLxoIml4MYkT',
		pattern: '\\s*((?:[a-z]{2}|global)\\s*=\\s*[A-Za-z0-9]{22}\\s*(,\\s*(?:[a-z]{2}|global)\\s*=\\s*[A-Za-z0-9]{22}\\s*)*)?', patternHelp: 'coppie "it=<id di 22 caratteri>" separate da virgole; il paese è il codice di due lettere, o global',
		help: 'Le playlist "Top 50 - <paese>" di Spotify che yG Music mostra come classifiche, in quest\'ordine. L\'id è l\'ultima parte del link della playlist. Vuoto: nessuna classifica.'
	},
	{
		key: 'topChartsFeatured', section: 'spotify', group: 'Classifiche', label: 'Classifiche in evidenza nella Home', kind: 'text', default: 'global,it,us,gb,es,fr,de',
		pattern: '\\s*((?:[a-z]{2}|global)\\s*(,\\s*(?:[a-z]{2}|global)\\s*)*)?', patternHelp: 'codici separati da virgole',
		help: 'Le altre stanno dietro "Mostra tutto".'
	},
	n({
		key: 'topChartsRefreshHours', section: 'spotify', group: 'Classifiche', label: 'Una classifica si rilegge da Spotify dopo (ore)',
		default: 6, min: 1, max: 168, help: 'Spotify le aggiorna una volta al giorno. Nel frattempo vale l\'ultima letta; rileggerla costa una pagina e la ricerca sul catalogo dei soli brani nuovi.'
	}),
	n({
		key: 'topChartsRetryHours', section: 'spotify', group: 'Classifiche', label: 'Brano non trovato sul catalogo: riprova dopo (ore)',
		default: 24, min: 1, max: 720, help: 'Fino ad allora la classifica resta senza quel brano.'
	}),
	n({
		key: 'topChartsWaitSeconds', section: 'spotify', group: 'Classifiche', label: 'Prima apertura di una classifica: attesa al massimo (secondi)',
		default: 30, min: 0, max: 120, help: 'Una classifica mai letta si prepara in una ventina di secondi; se ce ne sono altre in coda (dopo un aggiornamento del server) oltre questa attesa risulta non ancora disponibile.'
	}),
	n({
		key: 'topChartsPauseMs', section: 'spotify', group: 'Classifiche', label: 'Pausa dopo ogni brano cercato sul catalogo (millisecondi)',
		default: 200, min: 0, max: 5000, help: 'Le classifiche si preparano un brano alla volta, per non togliere richieste a chi sta ascoltando.'
	}),

	/* ---------- consigli ---------- */
	n({
		key: 'recommendedCount', section: 'consigli', group: 'Consigliati sotto le playlist', label: 'Brani mostrati (e a ogni "Aggiorna")',
		default: 10, min: 1, max: 50, help: 'Il blocco "Consigliati" in fondo alle proprie playlist di yG Music, come Spotify.'
	}),
	n({
		key: 'snoozeDays', section: 'consigli', group: 'Brani nascosti', label: '"Posticipa": fuori dai consigli per (giorni)',
		default: 30, min: 1, max: 365, help: 'Come Spotify: il brano non esce nei consigli, nei mix, nelle radio e nella riproduzione automatica.'
	}),
	n({
		key: 'whatsNewDays', section: 'consigli', group: 'Novità', label: 'Uscite degli artisti seguiti degli ultimi (giorni)',
		default: 60, min: 1, max: 365, help: 'La campanella "Novità" di yG Music, come Spotify (due mesi). Si rifà una volta al giorno e quando segui o smetti di seguire un artista.'
	}),
	n({
		key: 'whatsNewMax', section: 'consigli', group: 'Novità', label: 'Uscite mostrate al massimo',
		default: 100, min: 1, max: 1000, help: 'Come Spotify: le 100 più recenti.'
	}),
	n({
		key: 'discoverWeeklyDay', section: 'consigli', group: 'Settimanali', label: 'Scoperta settimanale: giorno del cambio (0 domenica … 6 sabato)',
		default: 1, min: 0, max: 6, help: 'Come Spotify: il lunedì, ora di Roma. Resta uguale tutta la settimana.'
	}),
	n({
		key: 'discoverWeeklySize', section: 'consigli', group: 'Settimanali', label: 'Scoperta settimanale: brani',
		default: 30, min: 5, max: 100, help: 'Come Spotify: 30 brani mai ascoltati né piaciuti.'
	}),
	n({
		key: 'discoverWeeklySeeds', section: 'consigli', group: 'Settimanali', label: 'Scoperta settimanale: brani di partenza',
		default: 10, min: 1, max: 30, help: 'Scelti fra i più ascoltati; per ognuno il Track Mix del catalogo (una richiesta).'
	}),
	n({
		key: 'releaseRadarDay', section: 'consigli', group: 'Settimanali', label: 'Radar delle novità: giorno del cambio (0 domenica … 6 sabato)',
		default: 5, min: 0, max: 6, help: 'Come Spotify: il venerdì, ora di Roma. Resta uguale tutta la settimana.'
	}),
	n({
		key: 'releaseRadarSize', section: 'consigli', group: 'Settimanali', label: 'Radar delle novità: brani al massimo',
		default: 30, min: 5, max: 100, help: 'Come Spotify: uscite degli artisti seguiti e dei più ascoltati.'
	}),
	n({
		key: 'releaseRadarDays', section: 'consigli', group: 'Settimanali', label: 'Radar delle novità: uscite degli ultimi (giorni)',
		default: 14, min: 1, max: 60, help: 'Spotify dice "le ultime settimane". Contati fino al giorno del cambio.'
	}),
	n({
		key: 'releaseRadarPerRelease', section: 'consigli', group: 'Settimanali', label: 'Radar delle novità: brani per uscita',
		default: 1, min: 1, max: 5, help: 'I più popolari di ogni album o singolo; una richiesta al catalogo per uscita.'
	}),
	n({
		key: 'likedGenresMin', section: 'consigli', group: 'Brani che ti piacciono', label: 'Filtri per genere da (brani piaciuti)',
		default: 30, min: 1, max: 1000, help: 'Come Spotify: i filtri a pillola compaiono da 30 brani in su.'
	}),
	n({
		key: 'onRepeatDays', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'On Repeat: ascolti degli ultimi (giorni)',
		default: 30, min: 1, max: 365, help: 'Come Spotify: i brani più ascoltati dell\'ultimo mese. Repeat Rewind prende i più ascoltati di prima, non più sentiti in questi giorni.'
	}),
	n({
		key: 'onRepeatMinPlays', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'On Repeat: ascolti minimi di un brano',
		default: 2, min: 1, max: 50, help: 'Un ascolto solo non è "in ripetizione".'
	}),
	n({
		key: 'onRepeatSize', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'On Repeat: brani al massimo',
		default: 30, min: 5, max: 100, help: 'Come Spotify: 30, in ordine misto (non è una classifica).'
	}),
	n({
		key: 'repeatRewindSize', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'Repeat Rewind: brani al massimo',
		default: 30, min: 5, max: 100, help: 'Come Spotify: 30. Contano solo gli ascolti con la data vera (dal 22/09/2026 e lo storico di Maloja), non i totali ricostruiti.'
	}),
	n({
		key: 'onRepeatRefreshDays', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'Si rifanno ogni (giorni)',
		default: 5, min: 1, max: 30, help: 'Come Spotify: ogni 5 giorni, ferme nel mezzo e uguali su ogni dispositivo.'
	}),
	n({
		key: 'onRepeatMinSongs', section: 'consigli', group: 'On Repeat e Repeat Rewind', label: 'Brani minimi perché la lista compaia',
		default: 10, min: 1, max: 100, help: 'Sotto questa soglia la tessera non c\'è; si riprova il giorno dopo.'
	}),
	n({
		key: 'likedGenresMax', section: 'consigli', group: 'Brani che ti piacciono', label: 'Filtri per genere al massimo',
		default: 15, min: 1, max: 50, help: 'Come Spotify: i 15 generi con più brani. Il genere è quello dell\'album sul catalogo, quando lo dice.'
	}),
	n({
		key: 'genrePlaylists', section: 'consigli', group: 'Generi', label: 'Playlist mostrate nella pagina di un genere',
		default: 50, min: 1, max: 100, help: 'Come Spotify: le playlist editoriali del catalogo per quel genere (una richiesta, in cache).'
	}),
	n({
		key: 'whatsNewArtists', section: 'consigli', group: 'Novità', label: 'Artisti seguiti controllati al massimo',
		default: 100, min: 1, max: 1000, help: 'Gli ultimi seguiti; una richiesta al catalogo per artista al giorno.'
	}),
	n({
		key: 'hiddenMax', section: 'consigli', group: 'Brani nascosti', label: 'Brani nascosti al massimo (per utente)',
		default: 5000, min: 100, max: 100000, help: 'Nascosti, posticipati, esclusi dal profilo dei gusti e tolti dallo Smart Shuffle, tutti insieme.'
	}),
	n({
		key: 'savedMixesMax', section: 'consigli', group: 'Mix e radio', label: 'Mix e radio salvabili in libreria (per utente)',
		default: 200, min: 10, max: 1000, help: 'Oltre, il più vecchio esce dalla libreria.'
	}),
	n({
		key: 'mixSize', section: 'consigli', group: 'Mix e radio', label: 'Brani di un mix (Daily Mix, per artista, per genere)',
		default: 50, min: 10, max: 200, help: 'Si rifanno una volta al giorno: una modifica si vede dal giorno dopo.'
	}),
	n({
		key: 'mixKnownPercent', section: 'consigli', group: 'Mix e radio', label: 'Brani che conosci in un mix (%)',
		default: 33, min: 0, max: 100, help: 'Gli altri sono nuovi: simili ai tuoi e mai ascoltati né piaciuti. Se il catalogo ne consiglia pochi, il mix si completa con brani che conosci.'
	}),
	n({
		key: 'mixFreshSeeds', section: 'consigli', group: 'Mix e radio', label: 'Brani del mix usati come semi per i nuovi',
		default: 10, min: 1, max: 30, help: 'Per ognuno si chiede al catalogo il Track Mix (una richiesta): più semi, più brani nuovi fra cui scegliere. Il mix di un genere usa la classifica del genere.'
	}),
	n({
		key: 'autoplayCount', section: 'consigli', group: 'Riproduzione automatica', label: 'Brani aggiunti ogni volta',
		default: 20, min: 1, max: 100, help: 'Quando la coda di yG Music finisce, come Spotify, continua con brani simili: quanti ne aggiunge alla volta.'
	}),
	n({
		key: 'autoplaySeeds', section: 'consigli', group: 'Riproduzione automatica', label: 'Ultimi brani ascoltati usati come semi',
		default: 5, min: 1, max: 10, help: 'Per ognuno si chiede al catalogo il Track Mix.'
	}),
	n({
		key: 'radioSize', section: 'consigli', group: 'Radio', label: 'Brani di una radio',
		default: 50, min: 10, max: 200, help: '"Vai alla radio del brano / dell\'artista" in yG Music: il brano o l\'artista, poi brani simili dal catalogo. Uguale per tutti per tutto il giorno.'
	}),
	n({
		key: 'recommendedSeeds', section: 'consigli', group: 'Consigliati sotto le playlist', label: 'Brani della playlist usati come semi',
		default: 6, min: 1, max: 20, help: 'Per ognuno si chiede al catalogo il Track Mix: più semi, consigli più vari ma più richieste. Si rifanno una volta al giorno.'
	}),
	n({ key: 'blendSize', section: 'consigli', group: 'Blend', label: 'Brani di una Blend', default: 50, min: 10, max: 200, help: 'Prima i brani che piacciono a tutti e due, poi uno a testa, e qualche novità. Si rifà una volta al giorno, uguale per i due.' }),
	n({ key: 'blendFreshPercent', section: 'consigli', group: 'Blend', label: 'Novità in una Blend (%)', default: 20, min: 0, max: 100, help: 'Brani che nessuno dei due ha mai ascoltato, simili ai preferiti di entrambi.' }),
	n({ key: 'blendInviteDays', section: 'consigli', group: 'Blend', label: "Giorni di validità di un link d'invito", default: 7, min: 1, max: 365, help: 'Poi il link non apre più niente e chi invita ne riceve uno nuovo.' }),
	n({ key: 'jamMaxHours', section: 'consigli', group: 'Jam', label: 'Durata massima di una Jam (ore)', default: 24, min: 1, max: 72, help: 'Poi la Jam finisce per tutti e il suo link non apre più niente (owner 12/12/2026: nessuna porta aperta sul catalogo).' }),
	n({ key: 'jamHostGraceMinutes', section: 'consigli', group: 'Jam', label: "Minuti di attesa se l'app di chi ospita si chiude", default: 5, min: 1, max: 60, help: 'Se in questo tempo non torna (una ricarica, una galleria), la Jam finisce.' }),
	n({ key: 'jamMaxPeople', section: 'consigli', group: 'Jam', label: 'Persone in una Jam, al massimo', default: 32, min: 2, max: 100, help: 'Chi ospita compreso, come Spotify.' }),
	n({ key: 'jamQueueShown', section: 'consigli', group: 'Jam', label: 'Brani della coda mostrati a chi partecipa', default: 50, min: 5, max: 200 }),
	n({ key: 'jamGuestSearchesPerMinute', section: 'consigli', group: 'Jam', label: 'Ricerche e aggiunte al minuto degli ospiti senza account, per Jam', default: 60, min: 1, max: 600, help: 'Tutti gli ospiti di una Jam insieme: uscire e rientrare non dà ricerche nuove.' }),
	n({ key: 'jamGuestGraceMinutes', section: 'consigli', group: 'Jam', label: "Minuti prima di togliere un ospite che non è più collegato", default: 10, min: 1, max: 120, help: 'Un ospite senza account che chiude la pagina (o non la apre mai) libera il suo posto dopo questo tempo.' }),
	n({ key: 'daylistSize', section: 'consigli', group: 'Daylist', label: 'Brani nella daylist', default: 50, min: 10, max: 200 }),
	n({ key: 'daylistFreshPercent', section: 'consigli', group: 'Daylist', label: 'Novità nella daylist (%)', default: 30, min: 0, max: 100, help: 'Il resto sono brani che ascolti di solito a quell\'ora.' }),
	n({ key: 'daylistDays', section: 'consigli', group: 'Daylist', label: 'Giorni di ascolti guardati', default: 90, min: 7, max: 730 }),
	n({ key: 'daylistMinListens', section: 'consigli', group: 'Daylist', label: 'Brani ascoltati a quell\'ora per farla', default: 10, min: 1, max: 200, help: 'Con meno, la daylist usa gli ascolti di tutte le ore; con meno ancora non c\'è.' }),
	n({ key: 'daylistEarlyMorning', section: 'consigli', group: 'Daylist', label: 'Inizio di «mattina presto» (ora)', default: 5, min: 0, max: 23, help: 'Le ore prima, fino a qui, sono ancora la notte del giorno prima.' }),
	n({ key: 'daylistMorning', section: 'consigli', group: 'Daylist', label: 'Inizio di «mattina» (ora)', default: 8, min: 0, max: 23 }),
	n({ key: 'daylistAfternoon', section: 'consigli', group: 'Daylist', label: 'Inizio di «pomeriggio» (ora)', default: 12, min: 0, max: 23 }),
	n({ key: 'daylistEvening', section: 'consigli', group: 'Daylist', label: 'Inizio di «sera» (ora)', default: 17, min: 0, max: 23 }),
	n({ key: 'daylistNight', section: 'consigli', group: 'Daylist', label: 'Inizio di «notte» (ora)', default: 21, min: 0, max: 23 }),
	n({ key: 'daylistLateNight', section: 'consigli', group: 'Daylist', label: 'Inizio di «notte fonda» (ora)', default: 1, min: 0, max: 23 }),
	n({ key: 'daylistUpbeatBpm', section: 'consigli', group: 'Daylist', label: '«Carico»: BPM medi almeno', default: 118, min: 60, max: 200, help: 'Insieme al volume medio: tempo e volume dei brani dal catalogo.' }),
	n({ key: 'daylistLoudGain', section: 'consigli', group: 'Daylist', label: '«Carico»: volume medio almeno (dB)', default: -9, min: -30, max: 0 }),
	n({ key: 'daylistCalmBpm', section: 'consigli', group: 'Daylist', label: '«Tranquillo»: BPM medi al massimo', default: 95, min: 40, max: 160 }),
	n({ key: 'daylistQuietGain', section: 'consigli', group: 'Daylist', label: '«Tranquillo»: o volume medio al massimo (dB)', default: -12, min: -30, max: 0 }),
	n({ key: 'daylistDecadePercent', section: 'consigli', group: 'Daylist', label: 'Decennio nel nome se ne viene almeno (%)', default: 60, min: 1, max: 100, help: 'Es. «anni \'90» quando la maggior parte dei brani è di quel decennio (solo decenni passati).' }),
	n({ key: 'daylistGenreArtists', section: 'consigli', group: 'Daylist', label: 'Artisti guardati per i generi del nome', default: 8, min: 1, max: 30 }),
	n({ key: 'daylistMoodSongs', section: 'consigli', group: 'Daylist', label: 'Brani guardati per l\'umore e il decennio', default: 25, min: 5, max: 100 }),
	n({ key: 'daylistWaitMs', section: 'consigli', group: 'Daylist', label: 'Attesa della daylist nella Home (ms)', default: 2500, min: 0, max: 20000, help: 'La prima volta i generi possono metterci di più: allora compare alla visita dopo.' }),
	n({ key: 'downloadSlowRatio', section: 'rete', group: 'Download lenti', label: 'Lento se arriva meno di (× la velocità del brano)', default: 1.5, min: 1, max: 10, step: 0.1, help: 'Un download che porta meno byte al secondo di quanti ne servono per ascoltare il brano, per questo fattore, riparte (owner 12/12/2026).' }),
	n({ key: 'downloadSlowGraceSeconds', section: 'rete', group: 'Download lenti', label: 'Secondi prima di giudicarlo', default: 8, min: 2, max: 120 }),
	n({ key: 'downloadSlowRetries', section: 'rete', group: 'Download lenti', label: 'Ripartenze al massimo', default: 2, min: 0, max: 10, help: 'Da un altro account se ne ha la stessa qualità, se no una connessione nuova; riprende dal byte a cui era arrivato.' }),
	n({ key: 'downloadSlowFallbackMinutes', section: 'rete', group: 'Download lenti', label: 'Minuti in MP3 320 invece di FLAC se resta lento', default: 30, min: 0, max: 1440 }),
	n({ key: 'downloadLogDays', section: 'rete', group: 'Download lenti', label: 'Giorni di registro dei download', default: 30, min: 1, max: 365 }),
	n({ key: 'blendMax', section: 'consigli', group: 'Blend', label: 'Blend e inviti per utente, al massimo', default: 20, min: 1, max: 200 })
]

export const DEFAULT_SETTINGS: Record<string, string> = Object.fromEntries(PARAMS.map((p) => [p.key, p.default]))
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]))

/** Il motivo per cui un valore non va, o undefined se va. */
export function invalid(key: string, value: string): string | undefined {
	const p = BY_KEY.get(key)
	if (!p) return `${key}: parametro sconosciuto`
	if (p.kind === 'text')
		return !p.pattern || new RegExp(`^(?:${p.pattern})$`).test(value) ? undefined : `${p.label}: ${p.patternHelp ?? 'valore non valido'}`
	if (p.kind === 'select') return p.options!.some(([v]) => v === value) ? undefined : `${p.label}: valore non previsto`
	const x = Number(value)
	if (value.trim() === '' || !Number.isFinite(x)) return `${p.label}: serve un numero`
	if (p.min !== undefined && x < p.min) return `${p.label}: almeno ${p.min}`
	if (p.max !== undefined && x > p.max) return `${p.label}: al massimo ${p.max}`
	return undefined
}
