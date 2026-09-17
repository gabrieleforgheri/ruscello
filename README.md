# Ruscello

Server compatibile **Subsonic / OpenSubsonic** — quindi con tutti i client che
parlano con Navidrome — che però non tiene nessuna libreria musicale su disco.
La ricerca copre **tutto il catalogo Deezer** e la riproduzione passa da
[`lucida`](https://www.npmjs.com/package/lucida): l'unica cosa che tocca il
disco è una cache dei brani in riproduzione.

## Come funziona

```
client Subsonic ──/rest/*──> Ruscello ──api.deezer.com──> metadati e ranking
                                 └──────lucida (ARL)────> stream + testi LRC
                                 └──────cache su disco──> seek e replay
```

- **Ricerca**: `search2`/`search3` interrogano Deezer in diretta. I risultati
  vengono riordinati con un ranking che mescola corrispondenza testuale e
  popolarità, così una query tipo `tyler potato salad` trova la traccia giusta
  anche se non è la più ascoltata.
- **Id**: un id Subsonic contiene l'id Deezer (`tr-559711712`, `al-…`, `ar-…`).
  Ogni risultato di ricerca è quindi riproducibile subito, senza importarlo.
- **Libreria**: non essendoci file, la libreria è quello che l'utente tocca.
  Preferiti, brani in playlist e ascolti fanno comparire i relativi album e
  artisti in `getArtists`, `getIndexes` e `getAlbumList2`. Finché è vuota, le
  liste ricadono sulle chart Deezer per non aprire su una schermata vuota.
- **Testi**: i testi sincronizzati arrivano dai metadati Deezer ed escono sia
  come `getLyrics` (testo piatto) sia come `getLyricsBySongId` (OpenSubsonic,
  con i tempi riga per riga).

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
stampata nei log. La pagina di amministrazione è su `/admin/`.

### Configurazione

| variabile | default | a cosa serve |
|---|---|---|
| `PORT` | `4533` | porta HTTP |
| `DATA_DIR` | `./data` | database, cache audio e chiave |
| `RUSCELLO_SECRET` | generata | cifra ARL e password a riposo |
| `CACHE_MAX_MB` | `2048` | tetto della cache audio (modificabile da `/admin/`) |

Tutto il resto (account Deezer, utenti, dimensione della cache, strategia di
uso degli account) si configura dalla pagina di amministrazione.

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

- **Nessuna transcodifica**: `maxBitRate` e `format` vengono ignorati e il
  brano esce nel formato originale. Servirebbe ffmpeg.
- **Il primo seek scarica tutta la traccia**: `lucida` sa restituire solo uno
  stream dal byte 0, quindi una richiesta con `Range` attende il file completo.
  Dal secondo ascolto il brano è in cache e il seek è immediato.
- **Le password degli utenti sono cifrate, non hashate**: l'autenticazione
  Subsonic con `t=md5(password+salt)` richiede che il server possa risalire
  alla password. Vale anche per Navidrome.
- Condivisioni, jukebox, podcast e radio internet rispondono vuoto.

## Sviluppo

```bash
npm run dev        # ricarica a ogni salvataggio
npm test           # ranking, envelope XML/JSON, autenticazione
npm run typecheck
```

Non c'è nessuno stage di build: Node esegue direttamente i sorgenti
TypeScript e usa `node:sqlite` per il database.
