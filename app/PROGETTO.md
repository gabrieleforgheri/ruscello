# yG Music

Web app per il telefono su `music.yrb4g.com/app/`: rifà Navify
(github.com/fredric27/navify, SwiftUI, di Federico Buffagni, che è d'accordo)
nel browser, perché su iPhone non si installano app fuori dall'App Store.

## Decisioni dell'owner (24/09/2026)
- In prova su `/app/`: la aprono gli admin di Ruscello e chi è in `appUtenti`
  (pannello → Generale). Feishin resta su `/`. Promozione: `appUtenti` = `*` e
  il telefono su `/` va a `/app/`.
- Aspetto di Navify: `#121212`, verde `#1DB954`, Plus Jakarta Sans. Nome "yG Music",
  icona yG; "Powered by Navify" con link al repo nel menu.
- Italiano e inglese (lingua del telefono). iPhone e Android curati (l'owner prova
  su Android vero). Tablet con impaginazione vera; il computer resta su Feishin.
- Prima versione: Home, Cerca, Libreria, album/artista/playlist, player e coda,
  testi sincronizzati, offline come Navify, modifica playlist con copertina.
  Qualità audio per Wi-Fi/dati/download. Menu: statistiche, link all'area
  personale, spazio usato, crediti. Niente mix "Fatti per te" né Radio.
- Installazione spiegata in tre posti: foglio in Safari, `/account/musica`,
  secondo bottone nella tile Musica (repo yG, alla promozione).
- Commit piccoli e frequenti; questo file si aggiorna quando cambia una decisione o una fase.

## Fasi
- [x] 0 scheletro: login SSO, home, album, player in sottofondo, schermata di blocco, AirPlay
      (in attesa della prova dell'owner su iPhone e Android)
- [ ] 1 schede Home/Cerca/Libreria, pagine, player grande, coda, shuffle/ripeti, timer, tablet
- [ ] 2 testi sincronizzati
- [ ] 3 modifica playlist e copertina (endpoint nuovo in Ruscello)
- [ ] 4 offline (service worker, Range → 206) e qualità
- [ ] 5 menu, foglio "Aggiungi alla Home", promozione

## Dove sta cosa
- `src/app.ts` (Ruscello): serve `dist/` su `/app/`, login, porta di prova.
  `src/sso.ts` `backTo`: dopo il login si torna alla pagina dell'app.
- `app/src/lib/`: `subsonic.ts` (client, niente credenziali: vale il cookie),
  `player.svelte.ts` (motore audio), `router.svelte.ts`, `i18n.ts` + `en.json`.
- `app/src/pages/`, `app/src/components/`: le schermate, sul modello dei file Swift
  di Navify con lo stesso nome.

## Provare e pubblicare
- `cd app && npm test` (traduzioni), `npx svelte-check`; `npm test` nella radice (server).
- In locale: `RUSCELLO=http://127.0.0.1:<porta> npx vite` con un Ruscello (o un finto
  Subsonic) dietro; Chrome via CDP a 393×852.
- Pubblicare: il tar come per Ruscello deve includere `app/` senza `node_modules`
  e `dist`; la build la fa il Dockerfile (stage `app`).

## Trappole
- Un solo `<audio>`: il brano dopo parte in "ended" cambiando `src`. Due elementi
  o Web Audio si fermano in sottofondo su iOS.
- Nei file sotto `index.html` e CSS i percorsi si scrivono senza `/app` (`/fonti/…`):
  Vite aggiunge la base da solo.
- I testi passati a `t()` devono essere letterali, o il controllo delle traduzioni non li vede.
