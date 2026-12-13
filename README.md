<p align="center">
  <img src=".github/assets/mark.svg" width="88" alt="Ruscello logo">
</p>

<h1 align="center">Ruscello</h1>

<p align="center">
  <b>A Subsonic bridge with superpowers.</b><br>
  Any Subsonic client gets a whole online catalogue without a music library on disk, plus an extended API for the things Subsonic never had.
</p>

<p align="center">
  <a href="https://github.com/gabrieleforgheri/ruscello/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/gabrieleforgheri/ruscello?color=0e9f8e"></a>
  <a href="https://github.com/gabrieleforgheri/ruscello/commits/main"><img alt="Commit activity" src="https://img.shields.io/github/commit-activity/m/gabrieleforgheri/ruscello"></a>
  <a href="https://github.com/gabrieleforgheri/ruscello/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/gabrieleforgheri/ruscello"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/node-24-339933?logo=nodedotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-no%20build%20step-3178C6?logo=typescript&logoColor=white">
  <img alt="OpenSubsonic" src="https://img.shields.io/badge/API-Subsonic%20%2F%20OpenSubsonic-0e9f8e">
</p>

<p align="center">
  <img src=".github/assets/dashboard.gif" width="880" alt="The Ruscello dashboard: server status, people listening right now, downloads, then a year of listening statistics">
</p>

## What it is

Ruscello sits between your music apps and an online catalogue. On one side it speaks
**Subsonic / OpenSubsonic**, so the apps you already use (Symfonium, DSub, Tempo, Amperfy,
Feishin…) just work. On the other side it searches and streams the catalogue live: no files to
rip, tag or index. Only metadata (SQLite) and a capped audio cache stay on disk.

Then it goes past the protocol. Next to `/rest` there is an **extended API** for the things a
modern player expects: a personal home, mixes, listening together, a year in review.

<p align="center">
  <img src=".github/assets/bridge.svg" width="880" alt="Subsonic apps and yG Music talk to Ruscello, which searches and streams an online catalogue, adds lyrics and credits, and keeps only metadata and a capped audio cache on disk">
</p>

## Highlights

**The bridge**
- Full Subsonic / OpenSubsonic API over GET and POST, XML or JSON.
- Every search result plays immediately: IDs carry the catalogue id, nothing has to be imported.
- Streams **while it downloads**, with exact `Content-Length` and real `206` ranges: playback
  starts in about 0.4 s even in FLAC, and seeking works on a file that is still arriving.
- Lossless, 320 and 128 per client and per network, with server-side cuts for `timeOffset`.
- Search that re-ranks the catalogue on text, popularity and the artists you follow, with typo,
  phrase, theme and lyric-line fallbacks. It has its own benchmark (`npm run bench:search`).
- One rule for when a play counts (half the song or 4 minutes, pauses excluded), whatever the client.

**The extended API** (`/app/api`)
- A personal **Home**, daily mixes, weekly discovery, new releases, on-repeat and rewind mixes,
  radio from any song or artist, a **daylist** that changes with the time of day.
- **Smart Shuffle**, Autoplay, hidden tracks, a private session.
- **Connect**: start on the phone, carry on on the laptop. **Jam**: listen together, remotely or
  in the same room, guests welcome without an account.
- **Blend**: a shared playlist that mixes two people's taste.
- **Wrapped**: the year in listening, as swipeable stories you can share.
- Synced lyrics, word by word where available; credits, artist bios, looping video canvases.
- Playlist imports from other services, matched against the catalogue in the background.

**The dashboard** (`/admin/`)
- Live status, who is listening right now and from which app, downloads and their speed.
- Listening statistics for the whole server or one person: trends, top songs, artists and albums,
  a year heatmap, hours and weekdays, milestones, CSV and JSON export.
- Users, per-device app passwords, catalogue accounts, every setting with its default and help.
- Its own login, or your SSO's: connected to authentik it takes the SSO's name, logo and colour.

<table>
  <tr>
    <td><img src=".github/assets/home.jpg" alt="Dashboard home: status, people listening now, downloads"></td>
    <td><img src=".github/assets/stats.jpg" alt="Server statistics: totals, daily trend, top songs, artists and albums"></td>
  </tr>
  <tr>
    <td><img src=".github/assets/stats-light.jpg" alt="The same statistics in the light theme"></td>
    <td><img src=".github/assets/login.jpg" alt="The dashboard's own login page"></td>
  </tr>
</table>

## yG Music

[yG Music](https://music.yrb4g.com) is a **separate product** that uses Ruscello: a player for
the web (installable as an app), iPhone and Mac. It is the main client of the extended API, but
any Subsonic app works with Ruscello and Ruscello does not need yG Music. The native apps have
their own repository; the web build happens to live in [`app/`](app/), so a Ruscello server can
also serve it at `/app/`.

## How it is built

- **Node 24 runs the TypeScript directly**: no build step for the server. Express 5, `node:sqlite`,
  four runtime dependencies.
- Two listeners on purpose: the API is the only thing worth exposing; the admin panel stays on a
  private address.
- Sign-in through any OpenID Connect provider, per-device app passwords for Subsonic apps,
  secrets encrypted at rest.
- Every tunable lives in the admin panel's settings, not in the code.
- Tests with `node:test`, type checks with `tsc`, a security review on every route change.

## Run it

```sh
npm install
npm start                 # API on :4533, admin on :4534
docker compose up -d      # or in Docker (the image also bundles yG Music's web build)
npm test && npm run typecheck
```

The first start creates the `admin` user and prints its password. Catalogue accounts are added
from `/admin/`. Environment variables are listed in [`.env.example`](.env.example).

## Changelog

Every deploy tags a version and publishes a [GitHub Release](https://github.com/gabrieleforgheri/ruscello/releases)
written from the Conventional Commits since the last one (`scripts/release.ts`).

## Production

Ruscello runs at [music.yrb4g.com](https://music.yrb4g.com), behind the
[yG](https://github.com/gabrieleforgheri/yG) sign-in, with yG Music as its main client.

The screenshots use a demo server: fictional people, real catalogue tracks.
