import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Subsonic autentica con t=md5(password+salt), quindi il server deve poter
// risalire alla password in chiaro: niente hash a senso unico, solo cifratura
// reversibile a riposo (stessa scelta di Navidrome).

function loadSecret(dataDir: string): Buffer {
	const fromEnv = process.env.RUSCELLO_SECRET
	if (fromEnv && fromEnv.length >= 16) return scryptSync(fromEnv, 'ruscello', 32)
	const keyFile = join(dataDir, 'secret.key')
	if (!existsSync(keyFile)) {
		mkdirSync(dirname(keyFile), { recursive: true })
		writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 })
	}
	return scryptSync(readFileSync(keyFile, 'utf8').trim(), 'ruscello', 32)
}

let key: Buffer | undefined

export function initSecrets(dataDir: string) {
	key = loadSecret(dataDir)
}

export function encrypt(plain: string): string {
	if (!key) throw new Error('secrets not initialised')
	const iv = randomBytes(12)
	const cipher = createCipheriv('aes-256-gcm', key, iv)
	const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
	return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64')).join('.')
}

export function decrypt(blob: string): string {
	if (!key) throw new Error('secrets not initialised')
	const [iv, tag, body] = blob.split('.').map((p) => Buffer.from(p, 'base64'))
	if (!iv || !tag || !body) throw new Error('malformed ciphertext')
	const decipher = createDecipheriv('aes-256-gcm', key, iv)
	decipher.setAuthTag(tag)
	return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
}
