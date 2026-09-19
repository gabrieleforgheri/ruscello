# Ruscello

Server compatibile **Subsonic / OpenSubsonic** — quindi con tutti i client che
parlano con Navidrome — che però non tiene nessuna libreria musicale su disco.
La ricerca copre **tutto il catalogo Deezer** e la riproduzione passa da
[`lucida`](https://www.npmjs.com/package/lucida): nessun brano viene importato
in libreria, sul disco restano solo i metadati e una cache a dimensione fissa.

## Come funziona

```
client Subsonic ──/rest/*──> Ruscello ──api.deezer.com──> metadati e ranking
                                 └──────lucida (ARL)────> stream + testi LRC
                                 └──────cache a tetto────> seek e replay
```

- **Ricerca**: `search2`/`search3` interrogano Deezer in diretta. I risultati
  vengono riordinati con un ranking che mescola corrispondenza testuale e
  popolarità, così una query tipo `tyler potato salad` trova la traccia giusta
  anche se non è la più ascoltata. La popolarità che Deezer dichiara (`rank`)
  misura la singola incisione e non chi la firma, quindi pesa anche il seguito
  dell'artista: se no, per `imagine` vinceva un omonimo del 2024 su John
  Lennon. Se la query è una frase e Deezer non risponde niente di credibile,
  può essere un verso: quale canzone sia lo dice il catalogo Apple (che i testi
  li indicizza), e la canzone si cerca poi su Deezer. Il banco di prova sta in
  `scripts/bench-search.ts` (`npm run bench:search`, va in rete).
- **Id**: un id Subsonic contiene l'id Deezer (`tr-559711712`, `al-…`, `ar-…`).
  Ogni risultato di ricerca è quindi riproducibile subito, senza importarlo.
- **Libreria**: non essendoci file, la libreria è quello che l'utente tocca.
  Preferiti, brani in playlist e ascolti fanno comparire i relativi album e
  artisti in `getArtists`, `getIndexes` e `getAlbumList2`. Finché è vuota, le
  liste ricadono sulle chart Deezer per non aprire su una schermata vuota.
- **Testi**: i testi sincronizzati arrivano dai metadati Deezer, e quando
  Deezer non ha i tempi si chiedono a [LRCLIB](https://lrclib.net) (archivio
  pubblico di file `.lrc`, senza chiave), scegliendo l'incisione che dura come
  la nostra. Escono sia come `getLyrics` (testo piatto) sia come
  `getLyricsBySongId` (OpenSubsonic, con i tempi riga per riga).

## Cosa finisce sul disco

Nessuna libreria musicale. In modo permanente si salvano solo **metadati**
(titoli, id Deezer, durate) nel database SQLite: testo, non audio.

L'audio passa da una **cache** in `DATA_DIR/cache`, che esiste per due motivi
tecnici e non per costruire una collezione:

- **il seek**: `lucida` restituisce solo uno stream dal byte 0, quindi senza un
  file locale una richiesta HTTP con `Range` non è servibile;
- **il replay**: riascoltare un brano non ribrucia una richiesta all'account
  Deezer.

I file non sono una libreria: si chiamano come l'id Deezer, non sono indicizzati
e nessuna funzione li cerca per artista o titolo. ### Qualità

| richiesta del client | cosa arriva |
|---|---|
| niente | la qualità predefinita del server (`preferredQuality`, default MP3 320) |
| `format=raw` | FLAC, il formato originale |
| `format=flac` | FLAC |
| `maxBitRate=320` | MP3 320 |
| `maxBitRate=128` (o qualunque valore < 320) | MP3 128 |
| `format=flac&maxBitRate=320` | MP3 320 — il tetto non viene mai superato |

`maxBitRate=0` significa "nessun limite", non "dammi l'originale": senza un
`format` esplicito vale la predefinita del server.

Una traccia fredda si serve **mentre si scarica**, con `Content-Length` esatto
e `206` reali: la riproduzione parte in ~0,4 s anche in FLAC, e il seek
funziona su un file ancora incompleto. La dimensione esatta arriva da Deezer
(`song.getData`), perché `lucida` non la espone — senza, la risposta sarebbe
`chunked` e diversi player non partono affatto con il FLAC.

Si regola da `/admin/`:

| impostazione | default | effetto |
|---|---|---|
| tetto della cache | `2048` MB | superato il tetto si butta la traccia usata meno di recente |
| scadenza | `0` = nessuna | se impostata, una traccia sparisce dopo N minuti dall'ultimo ascolto |

Una traccia in ascolto non viene mai cancellata, nemmeno per fare spazio: è il
file da cui il client sta leggendo.

## Avvio

```bash
npm install
npm start            # http://localhost:4533
```

Oppure con Docker:

```bash
docker compose up -d
```

Al primo avvio viene creato l'utente `admin` con una password casuale,
stampata nei log. La pagina di amministrazione è su `/admin/`, sulla porta
`ADMIN_PORT`.

Se esponi l'API a internet mettila **dietro un reverse proxy con TLS**:
l'autenticazione Subsonic viaggia come `t=md5(password+salt)`, che in chiaro è
intercettabile e riutilizzabile.

### Configurazione

L'API Subsonic e l'amministrazione ascoltano su **due porte distinte**, così si
possono legare a indirizzi diversi: la prima è quella che ha senso esporre, la
seconda custodisce gli ARL e le password degli utenti e va tenuta privata.
Ogni porta serve solo il suo: `/admin` sulla porta API risponde `404`, e
viceversa.

| variabile | default | a cosa serve |
|---|---|---|
| `PORT` | `4533` | porta dell'API Subsonic (`/rest`) |
| `ADMIN_PORT` | `4534` | porta dell'amministrazione (`/admin`) |
| `DATA_DIR` | `./data` | database, cache audio e chiave |
| `RUSCELLO_SECRET` | generata | cifra ARL e password a riposo |

Tutto il resto (account Deezer, utenti, durata e dimensione della cache,
strategia di uso degli account) si configura dalla pagina di amministrazione.

### Account Deezer

Servono uno o più **cookie ARL** (si prendono dai cookie di `deezer.com` dopo
il login). Si aggiungono da `/admin/`, vengono verificati subito contro Deezer
e salvati cifrati. Con più account le richieste girano in **round robin**; se
uno fallisce si passa al successivo e l'errore compare nella pagina admin.

Un account **premium** sblocca MP3 320 e FLAC; con un account free si ottiene
MP3 128.

## Client

Funziona con i client Subsonic/Navidrome: Symfonium, DSub, Substreamer,
play:Sub, Sonixd, Feishin, Tempo, Ultrasonic, amperfy. Nella configurazione del
client basta indirizzo del server, utente e password creati in `/admin/`.

## Limiti noti

- **Nessuna transcodifica, ma la qualità si sceglie lo stesso.** Deezer
  fornisce nativamente FLAC, MP3 320 e MP3 128, quindi `format` e `maxBitRate`
  del client vengono onorati chiedendo a Deezer il formato giusto invece di
  ricodificare. Bitrate arbitrari (192, 256) scendono al gradino sotto.
- **Il primo seek non attende più il file completo.** `lucida` restituisce solo
  uno stream dal byte 0, ma il download viene servito *mentre arriva*: una
  richiesta con `Range` aspetta solo i byte che le servono.
- **Le password degli utenti sono cifrate, non hashate**: l'autenticazione
  Subsonic con `t=md5(password+salt)` richiede che il server possa risalire
  alla password. Vale anche per Navidrome.
- Condivisioni, jukebox, podcast e radio internet rispondono vuoto.

## Sviluppo

```bash
npm run dev        # ricarica a ogni salvataggio
npm test           # ranking, envelope XML/JSON, autenticazione, ciclo di vita della cache
npm run typecheck
```

Non c'è nessuno stage di build: Node esegue direttamente i sorgenti
TypeScript e usa `node:sqlite` per il database.
