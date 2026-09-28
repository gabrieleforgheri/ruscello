# yG Music

Web app per il telefono su `music.yrb4g.com/app/`: rifà Navify
(github.com/fredric27/navify, SwiftUI, di Federico Buffagni, che è d'accordo)
nel browser, perché su iPhone non si installano app fuori dall'App Store.

## Decisioni dell'owner (24/09/2026)
- Su `/app/`, per tutti; dal 24/09 sostituisce Feishin anche sul computer (tolto
  dall'immagine; `/` porta a `/app/`, `src/web.ts`).
- Aspetto di Navify: `#121212`, verde `#1DB954`, Plus Jakarta Sans. Nome "yG Music",
  icona yG; "Powered by Navify" con link al repo nel menu.
- Italiano e inglese (lingua del telefono). iPhone e Android curati (l'owner prova
  su Android vero). Tablet e computer con la colonna a sinistra.
- Prima versione: Home, Cerca, Libreria, album/artista/playlist, player e coda,
  testi sincronizzati, offline come Navify, modifica playlist con copertina.
  Qualità audio per Wi-Fi/dati/download. Menu: statistiche, link all'area
  personale, spazio usato, crediti. Niente mix "Fatti per te" né Radio (cambiata il 26/09: vedi Smart Shuffle e mix).
- Installazione spiegata in tre posti: foglio in Safari, `/account/musica`,
  secondo bottone nella tile Musica (repo yG, alla promozione).
- Commit piccoli e frequenti; questo file si aggiorna quando cambia una decisione o una fase.

## Fasi
- [x] 0 scheletro: login SSO, player in sottofondo, schermata di blocco (provato dall'owner su iPhone)
- [x] 1 schede Home/Cerca/Libreria, pagine, player grande, coda, shuffle/ripeti, timer, tablet
- [x] 2 testi sincronizzati
- [x] 3 modifica playlist e copertina (`/app/api/playlist/:id/copertina`, `src/covers.ts`)
- [x] 4 offline (service worker `app/sw.js`, Range → 206) e qualità
- [x] 5 menu, statistiche, foglio "Aggiungi alla Home"
- [x] prova dell'owner su iPhone (barra di stato, mini player, cima delle pagine)
- [x] promozione (24/09): per tutti; in yG la sezione "Installala sul telefono" in `/account/musica` e il bottone nella tile
- [x] Feishin tolto (24/09): `/` → `/app/` per tutti, niente più `appUtenti`, `loginNotice`, `playerLogin`
- [x] computer (24/09): barra dei comandi in basso (`PlayerBar`), pannello a destra per coda e testi,
      testate orizzontali, righe a colonne, play sulle card, menu al centro, scorciatoie
      (spazio, ⌘/Ctrl+frecce, Esc). "Computer" = ≥900px con mouse (`lib/layout.svelte.ts`):
      un iPad in orizzontale resta tablet.
- [x] computer come Spotify desktop (24/09): barra in alto con Home, ricerca, "Installa l'app" (`lib/install.svelte.ts`)
      e la tendina dell'avatar al posto del menu laterale (`DesktopTop`, il testo
      sta in `query` di `Search.svelte`), libreria a sinistra (`Library` con `side`), pannello
      "in riproduzione" a destra (`NowPanel`, la copertina nella barra lo apre e chiude), mini player
      in finestra (`MiniWindow`, Document PiP, solo Chrome/Edge), schermo intero vero.
- Icona: `brand/` (180, 192, 512, 512 maskable, favicon, logo), dalla nota "g" blu dell'owner su `#121212`

- [x] Home viva (24/09): recenti e consigli da `/app/api/home` (`src/home.ts`: ascolti sommati per
      album, simili degli artisti "seme", classifiche), piu' `lib/recents.svelte.ts` (quello appena
      suonato, subito, e gli artisti seme). Si ricarica tornandoci, dopo un brano nuovo o un "mi piace".
      Il player manda `reportPlayback` (pause e fine brano). Decisione dell'owner: i consigli ci sono.
      I quadratini in cima (25/09, decisione dell'owner): prima le playlist piu' ascoltate negli ultimi
      3 giorni (fino a 4), poi gli album piu' ascoltati (fino a 2), poi i recenti (album e artisti);
      `lately()` in `src/home.ts` legge `listens`.

- [x] Connect (24/09), come Spotify Connect: i dispositivi dell'utente si vedono, uno suona alla
      volta, gli altri fanno da telecomando (`player.remote`) e possono prendersi la musica o
      passarla. Server `src/connect.ts` (in memoria, SSE + POST, attivo = chi fa `claim`), app
      `lib/connect.svelte.ts`, `DeviceSheet`. Si spegne per utente in Impostazioni (`user_prefs`).
      Identita' per scheda (sessionStorage), nome per browser.

- [x] Smart Shuffle e mix (26/09, decisioni dell'owner), come Spotify. Server `src/mixes.ts`, app
      `lib/smart.ts`, `lib/mixes.ts`, `queue.ts` (`sprinkle`, `keep`).
      - Consigli dal Track Mix di Deezer (`catalog.trackMix`): 6 brani della playlist fanno da semi e vince
        chi e' consigliato da piu' semi. Uno ogni tre, da 15 brani, su playlist tue, `dp-` e brani che ti
        piacciono (non album, artisti, mix). Tutto si rifa' una volta al giorno, uguale su ogni dispositivo.
      - Tasto shuffle a tre stati ovunque; `q.smart` resta acceso come lo shuffle. Nel player grande
        (anche `NowPanel`) il consiglio ha "-" e "+". "-" nasconde il brano **solo in quella playlist**, per
        l'utente (tabella `hidden`), con Annulla e la lista "Brani nascosti" in Impostazioni. "+" lo mette nella
        playlist (o "mi piace" su liked e `dp-`). Senza consigli: avviso e casuale normale.
      - Mix in Home: Daily Mix (artisti uniti dai "related" di Deezer), mix per artista e per genere, 3/4
        brani noti (ascolti di 90 giorni e "mi piace") e 1/4 nuovi. Ogni fila compare solo con abbastanza
        dati. Id `mx-…`, pagina playlist in sola lettura, solo in yG Music (non in `getPlaylists`).
        Si salvano in libreria (`user_prefs` `mix-salvati`) e si copiano come playlist; niente download.

- [x] Home come Spotify (28/09, decisione dell'owner): al posto del saluto avatar e pillole
      Tutti / Playlist / Album / Artisti, che filtrano quadratini e file (i mix contano come playlist).
      Solo nell'app: "Musica / Audiolibri" servirebbe il genere dal server (molti album non ce l'hanno).

- [x] Canvas di Spotify (28/09): il video in loop dietro al player a tutto schermo, al posto della
      copertina (che va piccola accanto al titolo). `src/spotify.ts` `canvas()`: ISRC Deezer → id
      Spotify (ricerca col token anonimo dell'embed) → canvaz-cache col token di un account vero
      (cookie `SPOTIFY_SP_DC` nel `.env` del VPS, TOTP coi segreti di spot-secrets-go). Interruttore
      in Impostazioni; non si carica coi dati mobili dichiarati, col risparmio dati, con meno animazioni.

## Dove sta cosa
- `src/app.ts` (Ruscello): serve `dist/` su `/app/`, login, porta di prova.
  `src/sso.ts` `backTo`: dopo il login si torna alla pagina dell'app.
- `src/app.ts` `/app/api/*`: chi sei, statistiche (solo le proprie), copertina playlist.
- `app/src/lib/`: `subsonic.ts` (client, niente credenziali: vale il cookie),
  `queue.ts` (regole della coda, pure e provate), `player.svelte.ts` (motore audio),
  `router.svelte.ts` (schede, pile, cronologia e strati), `gestures.ts`, `offline.svelte.ts`,
  `i18n.ts` + `en.json`.
- `app/src/pages/`, `app/src/components/`: le schermate, sul modello dei file Swift
  di Navify con lo stesso nome.

## Provare e pubblicare
- `cd app && npm test` (traduzioni), `npx svelte-check`; `npm test` nella radice (server).
- In locale: `RUSCELLO=http://127.0.0.1:<porta> npx vite` con un Ruscello (o un finto
  Subsonic) dietro; Chrome via CDP a 393×852.
- Contro i dati veri: `RUSCELLO=https://music.yrb4g.com npx vite`, e nel browser il cookie
  `ruscello_web` copiato da music.yrb4g.com a localhost (niente service worker: l'offline vero solo in produzione).
- Pubblicare: il tar come per Ruscello deve includere `app/` senza `node_modules`
  e `dist`; la build la fa il Dockerfile (stage `app`).

## Trappole
- Doppio tocco su una lista che si accorcia (togli, svuota la coda): il secondo tocco cade sulla
  riga salita sotto il dito. `shifting()`/`settled()` in `lib/gestures.ts` ignorano i tocchi sulle
  righe per 400 ms; un bottone nuovo che toglie righe deve passare da li'.
- `$state` profondo: `q.list[i]` e `q.source[j]` sono proxy diversi anche per la stessa voce.
  Le voci si confrontano per `key`, mai con `===`/`indexOf` (lo shuffle duplicava il brano in corso).
- Un solo `<audio>`: il brano dopo parte in "ended" cambiando `src`. Due elementi
  o Web Audio si fermano in sottofondo su iOS.
- Nei file sotto `index.html` e CSS i percorsi si scrivono senza `/app` (`/fonti/…`):
  Vite aggiunge la base da solo.
- I testi passati a `t()` devono essere letterali, o il controllo delle traduzioni non li vede.
- Gesti: lo scorrimento lo decide `touch-action` prima di noi. Orizzontali su `pan-y`,
  verticali solo su zone `none` (testata dei menu `.sheet-head`, copertina del player).
- Menu, player, coda e testi aggiungono una voce alla cronologia (`pushOverlay`): il tasto
  indietro di Android li chiude prima di cambiare pagina.
- Offline: le copertine si tengono solo per le cose scaricate (tre misure: 120/300/600,
  `Cover.svelte` arrotonda); le altre non si mettono in cache o crescerebbe senza fine.
- iOS 26, app installata: barra di stato opaca (`black`), scelta dell'owner. Con
  `black-translucent` la WebView parte da sotto l'ora ma e' alta quanto lo schermo meno la
  barra (WebKit bug 301108): in fondo resta una striscia di ~60 pt fuori dalla pagina, che
  nessun CSS o JS raggiunge, e le schede stanno sopra. Provata due volte (24/09, l'ultima
  `e5ea905`) e tolta due volte. Con la barra opaca l'ora resta su fondo nero: ne'
  `theme-color` ne' il fondo della pagina la ricolorano nell'app installata (provato).
  iOS legge lo stile solo all'installazione: cambiarlo vuol dire togliere e riaggiungere
  l'app. `fixBottomBand()` resta per chi l'ha installata con la barra trasparente.
- Connect: il JSON generale del server (100 kB) passava prima del limite di Connect e
  rifiutava la coda di una playlist lunga; il server teneva la vecchia e "suona sul Mac"
  ripartiva da quella. Ora `jsonBody()` (src/app.ts) salta `/app/api/connect/`. La prova
  locale con `scratch-connect.ts` non lo vedeva: montava connectRouter senza quel JSON.
- Connect: i POST di stato arrivano fuori ordine (quello con la coda lunga sale lento):
  il server tiene l'ultimo per `sent` (ora del dispositivo), stato e coda separati. Prova
  locale: `corsa.mjs` nello scratchpad, telefono con upload lento e 1500 brani in coda.
- Ascolti di Spotify nella pagina artista (`src/spotify.ts`): artista Spotify da MusicBrainz
  (link Deezer → artista → link Spotify; Wikidata non aveva Guè), ascoltatori e primi 5
  brani dallo stato iniziale di open.spotify.com/artist, gli altri da kworb.net. Nessuna
  API ufficiale: se cambiano le pagine, i numeri spariscono e la pagina resta com'era.
- Track Mix (`song.getSearchTrackMix`) sta sul gateway del sito di Deezer, non nell'API pubblica: risponde
  anche a un ospite (token da `deezer.getUserData`), quindi niente account lucida. Contiene anche il brano
  di partenza e doppioni con un altro id (si filtrano per `songKey`). `GENRE_ID` e' un sottogenere interno,
  non un id di `/genre`: il genere di un brano si sa solo dal suo album (`getAlbum`).
- Prova locale del player con Chrome via CDP: senza account Deezer lo stream fallisce e il player salta
  al brano dopo fino a fine coda. Si tengono appese le richieste `rest/stream` (`Fetch.enable`) e si
  resta nella stessa connessione: chiudendola partono e la coda si consuma.
- In Svelte, `() => (stato.x = y)` su un oggetto $state dà un avviso: graffe.
- Sfondi colorati assoluti in cima alle pagine (`.bg`): `z-index: -1`, se no sul computer
  coprono le righe (non posizionate) e il titolo sparisce.
- Connect: iPhone non fa partire l'audio senza un tocco su quel telefono: "passa la musica"
  verso un iPhone che non ha ancora suonato mostra "Tocca play per ascoltare qui".
  EventSource non riprova dopo una risposta d'errore (502 in un riavvio): si riapre a mano.
- Canvas: senza account i token anonimi non lo danno (embed: `canvas: null`; web player: 403 o
  risposta vuota). Serve `sp_dc`; la ricerca per ISRC col token dell'account risponde 429, quindi
  quella va col token dell'embed. Un video pesa anche 9 MB. Se si rompe (segreti TOTP ruotati,
  cookie scaduto) nel log c'e' `canvas: tr-… <errore>` e il player mostra la copertina.
