# Ruscello

Server **Subsonic / OpenSubsonic** senza libreria su disco: cerca in tutto il
catalogo Deezer e riproduce passando da [`lucida`](https://www.npmjs.com/package/lucida).
Sul disco restano solo metadati e una cache audio a tetto fisso. Gira su
`music.yrb4g.com`, dietro l'SSO di [yG](https://github.com/gabrieleforgheri/yG).

Node 24, TypeScript eseguito direttamente (nessuna build), `node:sqlite`.

## I pezzi

| dove | porta | cosa |
|---|---|---|
| `/rest` | API | Subsonic, per le app del telefono (Symfonium, DSub, Tempo, amperfy…) |
| `/app/` | API | **yG Music**, il player nel browser e sul telefono (`app/`, Svelte). `/` porta qui |
| `/admin/` | admin | amministrazione: custodisce ARL e password, va tenuta privata |
| `/portale` | admin | API interna per yrb4g.com: credenziali per dispositivo e import delle playlist |

- **Accesso.** yG Music usa il login di yrb4g.com (`src/sso.ts`, gruppo
  `svc-musica`). Le app Subsonic usano una **password per dispositivo**, creata
  e revocata da `yrb4g.com/account/musica`. L'admin usa authentik
  (`src/oidc.ts`, gruppo `svc-ruscello-admin`); HTTP Basic vale solo da loopback.
- **Ricerca** (`src/rank.ts`): Deezer in diretta, riordinato mescolando testo,
  popolarità del brano e seguito dell'artista. Una frase senza risultati
  credibili si prova come verso di una canzone. Banco di prova:
  `npm run bench:search` (va in rete).
- **Libreria**: è quello che l'utente tocca (preferiti, playlist, ascolti).
  Ogni id contiene l'id Deezer (`tr-…`, `al-…`, `ar-…`), quindi ogni
  risultato si riproduce senza importarlo.
- **Testi**: sincronizzati da Deezer, o da [LRCLIB](https://lrclib.net) quando
  Deezer non ha i tempi.
- **Ascolti** (`src/listens.ts`): decide il server quando un brano conta (metà
  o 4 minuti, pause escluse), con la stessa regola per ogni client. Statistiche
  per utente e "in ascolto ora". `scripts/import-maloja.ts` porta lo storico da Maloja.
- **Home e Connect** di yG Music: consigli dagli ascolti (`src/home.ts`), e i
  dispositivi dello stesso utente che si passano la musica come Spotify
  Connect (`src/connect.ts`).

La storia e le decisioni di yG Music stanno in `app/PROGETTO.md`.

## Audio e cache

Una traccia si serve **mentre si scarica**, con `Content-Length` esatto e `206`
veri: parte in ~0,4 s anche in FLAC e il seek funziona su un file incompleto.
La cache in `DATA_DIR/cache` esiste per il seek e per non richiedere di nuovo
a Deezer un brano appena sentito. Non è una libreria: i file hanno per nome
l'id Deezer. Tetto (default 2048 MB) e scadenza si regolano da `/admin/`; una
traccia in ascolto non si cancella mai.

Qualità: senza richiesta vale la predefinita del server (MP3 320);
`format=raw` o `flac` dà FLAC, `maxBitRate` sotto 320 dà MP3 128. Il tetto
chiesto dal client non si supera mai. MP3 320 e FLAC richiedono un account
Deezer premium.

## Avvio

```sh
npm install
npm start                 # API su :4533, admin su :4534
docker compose up -d      # oppure in Docker, che compila anche yG Music
```

Al primo avvio nasce l'utente `admin` con una password casuale, stampata nei
log. Gli account Deezer (cookie **ARL**) si aggiungono da `/admin/`: vengono
verificati, salvati cifrati e usati a turno, prima quelli adatti alla qualità
chiesta (premium per 320 e FLAC, free per 128). Chi ne aggiunge uno dice quando
ha aperto la prova gratuita: `src/avvisi.ts` gli scrive subito e prima della
fine, e scrive anche quando un ARL non va più o non è più premium, sempre in
copia a `ownerEmail` (Impostazioni → Avvisi).

| variabile | a cosa serve |
|---|---|
| `PORT`, `ADMIN_PORT` | `4533` API e yG Music, `4534` admin e portale |
| `DATA_DIR` | database, cache e chiave (default `./data`) |
| `RUSCELLO_SECRET` | cifra ARL e password; se manca si genera in `DATA_DIR` |
| `WEB_OIDC_*` | login di yG Music. Senza, yG Music non si apre |
| `OIDC_*` | login dell'admin con authentik. Senza, HTTP Basic |
| `YG_PORTAL_TOKEN` | apre `/portale` a yrb4g.com. Vuoto = spento |
| `YG_ADMIN_TOKEN` | yrb4g.com apre l'admin a chi è in `svc-ruscello-admin` |
| `PUBLIC_URL` | l'admin controlla che l'API risponda da fuori |
| `SMTP_*` | mail da `noreply@yrb4g.com` sugli account Deezer. Senza, vanno nel log |

Esposto a internet va **dietro TLS**: l'autenticazione Subsonic
(`t=md5(password+salt)`) in chiaro si riusa. Per lo stesso motivo le password
sono cifrate e non hashate, come in Navidrome.

## Limiti

- Nessuna transcodifica: 192 o 256 kbps scendono al gradino sotto (128).
- Condivisioni, jukebox, podcast e radio rispondono vuoto.
- Connect e lo stato delle importazioni vivono in memoria: un riavvio li perde
  (le playlist già scritte restano).

## Sviluppo

```sh
npm run dev             # server, ricarica a ogni salvataggio
npm test                # node --test src/
npm run typecheck
cd app && npm run dev   # yG Music con Vite
```
