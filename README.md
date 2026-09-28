# Ruscello

A **Subsonic / OpenSubsonic** server with no music library on disk: it searches the whole Deezer
catalogue and streams through [`lucida`](https://www.npmjs.com/package/lucida). Only metadata and
a capped audio cache stay on disk. It also serves **yG Music** (`app/`), a web player for phones
and computers. Runs at `music.yrb4g.com`, behind the [yG](https://github.com/gabrieleforgheri/yG) SSO.

Node 24, TypeScript run directly (no build), `node:sqlite`.

```sh
npm install
npm start                 # API on :4533, admin on :4534
docker compose up -d      # or in Docker, which also builds yG Music
npm test && npm run typecheck
```

The first start creates the `admin` user and prints its password. Deezer accounts (ARL cookies)
are added from `/admin/`.

Full documentation: [`CLAUDE.md`](CLAUDE.md) and the knowledge base in [`.claude/kb/`](.claude/kb/).
