import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { dropCover } from './covers.ts'
import { decrypt, encrypt } from './secrets.ts'
import { DEFAULT_SETTINGS } from './params.ts'

export type User = {
	id: number
	username: string
	password_enc: string
	is_admin: number
	created_at: number
	/** L'identita' SSO collegata. Nullo finche' nessuno l'ha mappata. */
	email: string | null
	/** L'URL della foto profilo dall'SSO. Nullo se non impostata. */
	avatar?: string | null
}

export type AppPassword = {
	id: number
	user_id: number
	label: string
	password_enc: string
	created_at: number
	last_used_at: number | null
}

export type Account = {
	id: number
	name: string
	arl_enc: string
	enabled: number
	status: string
	country: string | null
	premium: number
	last_check: number | null
	/** La prova gratuita Deezer: inizio (AAAA-MM-GG) e mesi. Nulli se non e' una prova. */
	trial_start: string | null
	trial_months: number | null
	/** Chi l'ha aggiunto dal pannello: a lui vanno gli avvisi (avvisi.ts). */
	added_by: string | null
	added_email: string | null
	added_at: number | null
}

export type Playlist = {
	id: number
	user_id: number
	name: string
	comment: string | null
	public: number
	created_at: number
	changed_at: number
}

let db: DatabaseSync

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_enc TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Una credenziale per dispositivo. Subsonic non sa fare OIDC — manda u= e
-- p=/t+s a ogni richiesta, e un client sul telefono non ha un browser in cui
-- completare un'autorizzazione — quindi l'unica credenziale revocabile
-- possibile e' questa: per-dispositivo, emessa dal portale, verificata qui.
-- Cifrata e non hashata per la stessa ragione di users.password_enc: da un
-- hash, md5(password+salt) non e' verificabile. Vedi secrets.ts.
CREATE TABLE IF NOT EXISTS app_passwords (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS app_passwords_user ON app_passwords(user_id);

-- Le mail gia' mandate per un account (avvisi.ts), una per tipo: cosi' un
-- riavvio non le rimanda. kind: aggiunto, prima-N, guasto, free.
CREATE TABLE IF NOT EXISTS account_notices (
  account_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, kind)
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  arl_enc TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'unknown',
  country TEXT,
  premium INTEGER NOT NULL DEFAULT 0,
  last_check INTEGER
);

-- Metadati Deezer in cache. id = 'tr-123' | 'al-123' | 'ar-123'
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind, name COLLATE NOCASE);
-- the genres' counts (catalog.ts genreCounts) go through this, not the whole table (0.5 s on 15/12/2026)
CREATE INDEX IF NOT EXISTS entities_genre ON entities(json_extract(json, '$.genre'), kind);

-- api.deezer.com answers that are not searches (albums, artists, charts): they
-- outlive a restart, so a deploy does not redo every call (catalog.ts dz()).
CREATE TABLE IF NOT EXISTS deezer_memo (
  path TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deezer_memo_at ON deezer_memo(at);

-- Deezer artist → Spotify artist and its avatar (spotify.ts). spotify_id NULL:
-- no match when checked_at was written, asked again after spotifyRecheckDays.
CREATE TABLE IF NOT EXISTS spotify_artists (
  deezer_id TEXT PRIMARY KEY,
  spotify_id TEXT,
  avatar TEXT,
  checked_at INTEGER NOT NULL
);

-- Blend (blends.ts): two users' tastes in one list, like Spotify's. token is the invite
-- link until the guest accepts (then NULL); guest NULL = invite not accepted yet.
CREATE TABLE IF NOT EXISTS blends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner INTEGER NOT NULL,
  guest INTEGER,
  token TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

-- Spotify's genres of a Spotify artist (spotify.artistGenres, for Wrapped): a JSON array,
-- asked again after spotifyRecheckDays.
CREATE TABLE IF NOT EXISTS spotify_genres (
  spotify_id TEXT PRIMARY KEY,
  genres TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);

-- Spotify's Top 50 charts (charts.ts). spotify_tracks: Spotify song -> Deezer song, deezer_id
-- NULL when Deezer does not have it (asked again after topChartsRetryHours). charts: the last
-- list built for a chart, a JSON array of tr- ids in order; built_at 0 = to be rebuilt.
CREATE TABLE IF NOT EXISTS spotify_tracks (
  spotify_id TEXT PRIMARY KEY,
  deezer_id TEXT,
  checked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS charts (
  code TEXT PRIMARY KEY,
  built_at INTEGER NOT NULL,
  tracks TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stars (
  user_id INTEGER NOT NULL,
  entity_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, entity_id)
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL,
  entity_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, entity_id)
);

CREATE TABLE IF NOT EXISTS plays (
  user_id INTEGER NOT NULL,
  entity_id TEXT NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  last_played INTEGER NOT NULL,
  PRIMARY KEY (user_id, entity_id)
);

-- Un evento per ascolto: plays tiene solo il totale e l'ultima volta, che
-- basta ai client ma non a dire quando si e' ascoltato cosa. source dice da
-- dove arriva: scrobble del client, stream senza scrobble, i totali di plays
-- ricostruiti (tutti datati all'ultimo ascolto) o lo storico di Maloja.
CREATE TABLE IF NOT EXISTS listens (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  entity_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  client TEXT,
  quality TEXT,
  source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS listens_user_at ON listens(user_id, at);
CREATE INDEX IF NOT EXISTS listens_entity ON listens(entity_id);

CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  comment TEXT,
  public INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
  playlist_id INTEGER NOT NULL,
  pos INTEGER NOT NULL,
  entity_id TEXT NOT NULL,
  PRIMARY KEY (playlist_id, pos)
);

-- Le sessioni del player nel browser (music.yrb4g.com), aperte col login di
-- yrb4g.com (sso.ts). Nel cookie c'e' un token casuale, qui solo il suo
-- sha256: chi legge il database non puo' usarle. Stanno qui e non in un
-- cookie cifrato perche' si devono poter chiudere da fuori: chi esce dal
-- gruppo svc-musica (portale /sincronizza) o chiede "Esci".
CREATE TABLE IF NOT EXISTS web_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS web_sessions_user ON web_sessions(user_id);

-- Le preferenze di un utente che valgono su tutti i suoi dispositivi (yG
-- Music: "connect", il controllo da un dispositivo all'altro).
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- I brani che l'utente ha tolto dai consigli di una playlist (il "-" dello
-- Smart Shuffle di yG Music). context_id: id della playlist, 'liked' o 'dp-...'.
CREATE TABLE IF NOT EXISTS download_log (
  at INTEGER NOT NULL,
  track TEXT NOT NULL,
  quality TEXT NOT NULL,
  account_id INTEGER,
  via TEXT,
  bytes INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  restarts INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  duration INTEGER
);
CREATE INDEX IF NOT EXISTS download_log_at ON download_log (at);
CREATE TABLE IF NOT EXISTS hidden (
  user_id INTEGER NOT NULL,
  context_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, context_id, entity_id)
);
`

export function initDb(dataDir: string): DatabaseSync {
	mkdirSync(dataDir, { recursive: true })
	db = new DatabaseSync(join(dataDir, 'ruscello.db'))
	settingsMemo = undefined
	numbers.clear()
	db.exec('PRAGMA journal_mode = WAL')
	db.exec('PRAGMA foreign_keys = ON')
	// Se un altro processo sta scrivendo (uno script di manutenzione, una
	// migrazione) si aspetta invece di fallire subito con "database is locked".
	db.exec('PRAGMA busy_timeout = 5000')
	db.exec(SCHEMA)
	migrate()
	refuseOrphans()
	return db
}

/** What is still running when a user is deleted (a song, an import, a Wrapped being built) writes
 *  later: it would leave rows of nobody. Refused here, whoever writes. A playlist fails loudly, its
 *  songs would follow it; the rest is dropped in silence, some of it is written from a timer. */
function refuseOrphans() {
	for (const table of ['listens', 'plays', 'stars', 'ratings', 'hidden', 'user_prefs', 'app_passwords', 'web_sessions', 'playlists'])
		db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_needs_user BEFORE INSERT ON ${table}
			WHEN NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id)
			BEGIN SELECT RAISE(${table === 'playlists' ? "ABORT, 'utente inesistente'" : 'IGNORE'}); END`)
}

/** Le modifiche che `CREATE TABLE IF NOT EXISTS` non sa fare da se'. */
function migrate() {
	// L'email e' il ponte con l'identita' SSO: authentik la verifica, il
	// portale la asserisce, qui dice a quale utente musica appartiene. UNIQUE
	// con un indice e non nella colonna, perche' ALTER TABLE non sa aggiungere
	// un vincolo; in SQLite un indice unico accetta piu' NULL, e i NULL qui
	// sono gli utenti non ancora mappati.
	const colonne = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
	if (!colonne.some((c) => c.name === 'email'))
		db.exec('ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE')
	db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email)')
	if (!colonne.some((c) => c.name === 'avatar'))
		db.exec('ALTER TABLE users ADD COLUMN avatar TEXT')

	// La prova gratuita e chi ha aggiunto l'account, per gli avvisi (avvisi.ts).
	const suAccount = db.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]
	for (const [nome, tipo] of [['trial_start', 'TEXT'], ['trial_months', 'INTEGER'], ['added_by', 'TEXT'], ['added_email', 'TEXT'], ['added_at', 'INTEGER']])
		if (!suAccount.some((c) => c.name === nome)) db.exec(`ALTER TABLE accounts ADD COLUMN ${nome} ${tipo}`)

	// 1 = the Spotify artist was proven by the recordings; rows matched before (by name alone) are checked again
	const spCols = db.prepare('PRAGMA table_info(spotify_artists)').all() as { name: string }[]
	if (!spCols.some((c) => c.name === 'verified')) db.exec('ALTER TABLE spotify_artists ADD COLUMN verified INTEGER')

	// the song's length, to tell a download slower than the song
	const dlCols = db.prepare('PRAGMA table_info(download_log)').all() as { name: string }[]
	if (!dlCols.some((c) => c.name === 'duration')) db.exec('ALTER TABLE download_log ADD COLUMN duration INTEGER')
	// why it failed, for the dashboard
	if (!dlCols.some((c) => c.name === 'error')) db.exec('ALTER TABLE download_log ADD COLUMN error TEXT')

	// nextId: rows deleted before ids were counted are unknown, so the first time it skips well past them
	for (const table of ['users', 'playlists'] as const) {
		const top = usedIds(table)
		setSetting(`lastId:${table}`, String(top && !getSetting(`lastId:${table}`) ? top + 1000 : top))
	}

	// La password di oggi diventa una app password chiamata "prima del
	// portale": nessun client si accorge di niente, e ognuno la revoca quando
	// ha finito di ri-appaiare le sue app.
	//
	// UNA VOLTA SOLA, e il flag non e' pigrizia: senza, il primo utente che
	// revoca tutte le proprie credenziali se le vedrebbe tornare al riavvio
	// successivo — cioe' una revoca che non revoca.
	if (getSetting('appPasswordsSeeded') !== 'si') {
		db.prepare(
			`INSERT INTO app_passwords (user_id, label, password_enc, created_at)
			 SELECT id, ?, password_enc, ? FROM users
			 WHERE id NOT IN (SELECT user_id FROM app_passwords)`
		).run('prima del portale', Date.now())
		setSetting('appPasswordsSeeded', 'si')
	}

	// Lo storico parte dai totali: N ascolti di un brano diventano N eventi,
	// tutti al suo ultimo ascolto, perche' le altre date non sono mai state
	// salvate. Classifiche e totali tornano, l'andamento prima di oggi no.
	// Una volta sola, come sopra: rifarlo raddoppierebbe tutto.
	if (getSetting('listensSeeded') !== 'si') {
		transaction(() => {
			db.exec(
				`WITH RECURSIVE n(user_id, entity_id, at, k) AS (
				   SELECT user_id, entity_id, last_played, play_count FROM plays
				   WHERE play_count > 0 AND entity_id LIKE 'tr-%'
				   UNION ALL SELECT user_id, entity_id, at, k - 1 FROM n WHERE k > 1)
				 INSERT INTO listens (user_id, entity_id, at, source)
				 SELECT user_id, entity_id, at, 'plays' FROM n`
			)
			setSetting('listensSeeded', 'si')
		})
	}
}

export function getDb(): DatabaseSync {
	if (!db) throw new Error('db not initialised')
	return db
}

/** O tutto o niente. Una scrittura in piu' passi interrotta a meta' lascia i
 *  dati a meta': riscrivere una playlist significa cancellarne i brani e
 *  reinserirli, e un errore dopo 80 inserimenti su 249 ne aveva fatti sparire
 *  163 per sempre. Dentro una transazione, un errore riporta tutto a prima. */
export function transaction<T>(fn: () => T): T {
	const conn = getDb()
	conn.exec('BEGIN IMMEDIATE')
	try {
		const result = fn()
		conn.exec('COMMIT')
		return result
	} catch (err) {
		conn.exec('ROLLBACK')
		throw err
	}
}

/* ---------- settings ---------- */

export { DEFAULT_SETTINGS }

// Una copia in memoria: la ricerca legge i suoi parametri migliaia di volte
// per query. Si rifa' a ogni scrittura e a ogni initDb.
let settingsMemo: Map<string, string> | undefined
const numbers = new Map<string, number>()

function settingsRows(): Map<string, string> {
	if (settingsMemo) return settingsMemo
	const rows = getDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
	settingsMemo = new Map(rows.map((r) => [r.key, r.value]))
	return settingsMemo
}

export function getSetting(key: string): string {
	// senza database (i test delle funzioni pure) valgono i predefiniti
	const value = db ? settingsRows().get(key) : undefined
	return value ?? DEFAULT_SETTINGS[key] ?? ''
}

/** Un parametro numerico (vedi params.ts); se il valore salvato non e' un
 *  numero vale il predefinito. */
export function param(key: string): number {
	let x = numbers.get(key)
	if (x !== undefined) return x
	x = Number(getSetting(key))
	if (getSetting(key).trim() === '' || !Number.isFinite(x)) x = Number(DEFAULT_SETTINGS[key])
	numbers.set(key, x)
	return x
}

export function setSetting(key: string, value: string) {
	getDb()
		.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
		.run(key, value)
	settingsMemo = undefined
	numbers.clear()
}

export function allSettings(): Record<string, string> {
	return { ...DEFAULT_SETTINGS, ...Object.fromEntries(settingsRows()) }
}

/* ---------- ids ---------- */

/** The highest id ever used in the table: SQLite gives a deleted last id to the next row. */
function usedIds(table: 'users' | 'playlists'): number {
	const { top } = getDb().prepare(`SELECT coalesce(max(id), 0) AS top FROM ${table}`).get() as { top: number }
	return Math.max(top, Number(getSetting(`lastId:${table}`)) || 0)
}

/** An id never used before: what is still tied to a deleted one (a session, a playlist's share
 *  key, a copy in memory) must not open the new row. migrate() counts the rows already there. */
export function nextId(table: 'users' | 'playlists'): number {
	const id = usedIds(table) + 1
	setSetting(`lastId:${table}`, String(id))
	return id
}

/* ---------- users ---------- */

export function createUser(username: string, password: string, isAdmin: boolean): User {
	getDb()
		.prepare('INSERT INTO users (id, username, password_enc, is_admin, created_at) VALUES (?, ?, ?, ?, ?)')
		.run(nextId('users'), username, encrypt(password), isAdmin ? 1 : 0, Date.now())
	return getUser(username)!
}

export function getUser(username: string): User | undefined {
	return getDb().prepare('SELECT * FROM users WHERE username = ?').get(username) as User | undefined
}

export function listUsers(): User[] {
	return getDb().prepare('SELECT * FROM users ORDER BY username').all() as User[]
}

export function userPassword(user: User): string {
	return decrypt(user.password_enc)
}

export function setUserPassword(id: number, password: string) {
	getDb().prepare('UPDATE users SET password_enc = ? WHERE id = ?').run(encrypt(password), id)
}

export function getUserByEmail(email: string): User | undefined {
	return getDb().prepare('SELECT * FROM users WHERE email = ?').get(email) as User | undefined
}

/** The name is also what Subsonic apps log in with: changing it, they need the new one. */
export function setUsername(id: number, username: string) {
	getDb().prepare('UPDATE users SET username = ? WHERE id = ?').run(username, id)
}

/** Collega un utente musica a un'identita' SSO. `null` scollega. */
export function setUserEmail(id: number, email: string | null) {
	getDb().prepare('UPDATE users SET email = ? WHERE id = ?').run(email, id)
}

/** Aggiorna la foto profilo dell'utente (URL dall'SSO). `null` la rimuove. */
export function setUserAvatar(id: number, avatar: string | null) {
	getDb().prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, id)
}

export function deleteUser(id: number) {
	const d = getDb()
	const playlists = d.prepare('SELECT id FROM playlists WHERE user_id = ?').all(id) as { id: number }[]
	transaction(() => {
		d.prepare('DELETE FROM users WHERE id = ?').run(id)
		d.prepare('DELETE FROM stars WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM plays WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM listens WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM ratings WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM user_prefs WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM hidden WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM app_passwords WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM web_sessions WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id = ?)').run(id)
		d.prepare('DELETE FROM playlists WHERE user_id = ?').run(id)
		d.prepare('DELETE FROM blends WHERE owner = ? OR guest = ?').run(id, id)
		d.prepare('DELETE FROM settings WHERE key = ?').run(`playqueue:${id}`)
	})
	settingsMemo = undefined // the play queue too
	for (const p of playlists) dropCover(p.id)
}

/** Everything the database has about a user, for them to download (GDPR art. 15 and 20). Secrets stay
 *  out: a password or a session token is not data about them, and the file ends up in a Downloads folder. */
export function exportUser(u: User) {
	const d = getDb()
	const all = (sql: string) => d.prepare(sql).all(u.id) as Record<string, unknown>[]
	const song = "e.name AS name, json_extract(e.json, '$.artist') AS artist"
	const tracks = d.prepare(`SELECT t.entity_id AS id, ${song} FROM playlist_tracks t LEFT JOIN entities e ON e.id = t.entity_id WHERE t.playlist_id = ? ORDER BY t.pos`)
	const { password_enc: _, ...account } = u as User & { password_enc?: string }
	return {
		account,
		preferences: all('SELECT key, value FROM user_prefs WHERE user_id = ?'),
		app_passwords: all('SELECT label, created_at, last_used_at FROM app_passwords WHERE user_id = ?'),
		web_sessions: all('SELECT created_at, expires_at FROM web_sessions WHERE user_id = ?'),
		playlists: all('SELECT id, name, comment, public, created_at, changed_at FROM playlists WHERE user_id = ?').map((p) => ({ ...p, tracks: tracks.all(Number(p.id)) })),
		favourites: all(`SELECT s.*, ${song} FROM stars s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.user_id = ?`),
		ratings: all(`SELECT s.*, ${song} FROM ratings s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.user_id = ?`),
		play_counts: all(`SELECT s.*, ${song} FROM plays s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.user_id = ?`),
		listens: all(`SELECT s.*, ${song} FROM listens s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.user_id = ? ORDER BY s.at`),
		hidden: all(`SELECT s.*, ${song} FROM hidden s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.user_id = ?`),
		blends: all('SELECT created_at FROM blends WHERE ?1 IN (owner, guest)'),
		play_queue: getSetting(`playqueue:${u.id}`) || null
	}
}

export function getUserPref(userId: number, key: string): string | undefined {
	return (getDb().prepare('SELECT value FROM user_prefs WHERE user_id = ? AND key = ?').get(userId, key) as { value: string } | undefined)?.value
}

export function setUserPref(userId: number, key: string, value: string) {
	getDb()
		.prepare('INSERT INTO user_prefs (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value')
		.run(userId, key, value)
}

/* ---------- app password ---------- */

export function listAppPasswords(userId: number): AppPassword[] {
	return getDb()
		.prepare('SELECT * FROM app_passwords WHERE user_id = ? ORDER BY created_at')
		.all(userId) as AppPassword[]
}

/** Genera, salva e restituisce la password IN CHIARO: e' l'unico momento in
 *  cui esiste fuori dal database, e il portale la mostra una volta sola. */
export function createAppPassword(userId: number, label: string): { id: number; password: string } {
	const password = randomBytes(12).toString('base64url')
	const info = getDb()
		.prepare('INSERT INTO app_passwords (user_id, label, password_enc, created_at) VALUES (?, ?, ?, ?)')
		.run(userId, label, encrypt(password), Date.now())
	return { id: Number(info.lastInsertRowid), password }
}

export function deleteAppPassword(id: number, userId: number): boolean {
	const info = getDb()
		.prepare('DELETE FROM app_passwords WHERE id = ? AND user_id = ?')
		.run(id, userId)
	return Number(info.changes) > 0
}

/** Gli utenti collegati a un'identita' SSO. Gli altri (nessuna email) sono i
 *  conti nati prima del portale, che nessuna sincronizzazione deve toccare. */
export function usersWithEmail(): User[] {
	return getDb().prepare('SELECT * FROM users WHERE email IS NOT NULL').all() as User[]
}

export function deleteAppPasswordsOf(userId: number): number {
	return Number(getDb().prepare('DELETE FROM app_passwords WHERE user_id = ?').run(userId).changes)
}

export function appPasswordPlain(row: AppPassword): string {
	return decrypt(row.password_enc)
}

/** L'ultimo uso serve a rispondere "quale dispositivo e' ancora vivo?" nel
 *  portale. Non al minuto: i client Subsonic chiamano in continuazione, e una
 *  scrittura per richiesta sarebbe rumore su disco per un dato che si guarda
 *  una volta al mese. */
export function touchAppPassword(row: AppPassword, now = Date.now()) {
	if (row.last_used_at && now - row.last_used_at < 60_000) return
	getDb().prepare('UPDATE app_passwords SET last_used_at = ? WHERE id = ?').run(now, row.id)
}

/* ---------- sessioni del player nel browser ---------- */

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

/** Restituisce il token IN CHIARO: va nel cookie e non si salva altrove. */
export function createWebSession(userId: number, days: number, now = Date.now()): string {
	const token = randomBytes(32).toString('base64url')
	const d = getDb()
	// quelle scadute si buttano qui: e' l'unico momento in cui se ne crea una
	d.prepare('DELETE FROM web_sessions WHERE expires_at < ?').run(now)
	d.prepare('INSERT INTO web_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
		tokenHash(token), userId, now, now + days * 86_400_000
	)
	return token
}

export function webSessionUser(token: string, now = Date.now()): User | undefined {
	return getDb()
		.prepare('SELECT u.* FROM web_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
		.get(tokenHash(token), now) as User | undefined
}

export function deleteWebSession(token: string) {
	getDb().prepare('DELETE FROM web_sessions WHERE token_hash = ?').run(tokenHash(token))
}

export function deleteWebSessionsOf(userId: number): number {
	return Number(getDb().prepare('DELETE FROM web_sessions WHERE user_id = ?').run(userId).changes)
}

/* ---------- accounts ---------- */

export function listAccounts(): Account[] {
	return getDb().prepare('SELECT * FROM accounts ORDER BY id').all() as Account[]
}

export type NewAccount = {
	trialStart?: string | null
	trialMonths?: number | null
	addedBy?: string | null
	addedEmail?: string | null
}

export function addAccount(name: string, arl: string, extra: NewAccount = {}): number {
	const info = getDb()
		.prepare('INSERT INTO accounts (name, arl_enc, trial_start, trial_months, added_by, added_email, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(name, encrypt(arl), extra.trialStart ?? null, extra.trialMonths ?? null, extra.addedBy ?? null, extra.addedEmail ?? null, Date.now())
	return Number(info.lastInsertRowid)
}

export function getAccount(id: number): Account | undefined {
	return getDb().prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Account | undefined
}

export function noticesSent(): Set<string> {
	const rows = getDb().prepare('SELECT account_id, kind FROM account_notices').all() as { account_id: number; kind: string }[]
	return new Set(rows.map((r) => `${r.account_id}:${r.kind}`))
}

export function markNotice(accountId: number, kind: string) {
	getDb().prepare('INSERT OR IGNORE INTO account_notices (account_id, kind, sent_at) VALUES (?, ?, ?)').run(accountId, kind, Date.now())
}

export function clearNotice(accountId: number, kind: string) {
	getDb().prepare('DELETE FROM account_notices WHERE account_id = ? AND kind = ?').run(accountId, kind)
}

export function accountArl(account: Account): string {
	return decrypt(account.arl_enc)
}

export function updateAccountStatus(
	id: number,
	status: string,
	country: string | null,
	premium: boolean
) {
	getDb()
		.prepare('UPDATE accounts SET status = ?, country = ?, premium = ?, last_check = ? WHERE id = ?')
		.run(status, country, premium ? 1 : 0, Date.now(), id)
}

export function setAccountEnabled(id: number, enabled: boolean) {
	getDb().prepare('UPDATE accounts SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id)
}

export function deleteAccount(id: number) {
	getDb().prepare('DELETE FROM accounts WHERE id = ?').run(id)
	getDb().prepare('DELETE FROM account_notices WHERE account_id = ?').run(id)
}
