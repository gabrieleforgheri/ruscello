// How the admin dashboard looks: name, logo, accent colour and home link.
//
// Three layers, the first non-empty value wins: the admin's own settings
// (Impostazioni › Aspetto), then the SSO's brand when OIDC points to an
// authentik (its public `brands/current` endpoint: title, logo, `--ak-accent`
// in the custom CSS), then Ruscello's own neutral look. Owner's choice,
// 13/12/2026: a dashboard anyone can run, that takes on the look of the
// hosted SSO when there is one (the yG Music + Ruscello case).

import { getSetting } from './db.ts'
import { oidcConfig } from './oidc.ts'

export type Brand = { name: string; accent: string; logo: string | null; home: string | null; sso: string | null }

const NEUTRAL = { name: 'Ruscello', accent: '#0e9f8e' }
const HOUR = 3_600_000

type SsoBrand = { title?: string; logo?: string; accent?: string; home?: string }
let cached: { at: number; brand: SsoBrand; logo?: { type: string; body: Buffer } } | undefined

/** `--ak-accent` from authentik's custom CSS, following `var(--x)` through the
 *  same CSS (the first definition is the dark theme's). */
export function accentFromCss(css: string): string | undefined {
	const value = (name: string) => new RegExp(`${name}\\s*:\\s*([^;}]+)`).exec(css)?.[1]?.trim()
	let v = value('--ak-accent')
	for (let i = 0; i < 5 && v?.startsWith('var('); i++) v = value(v.slice(4).split(/[,)]/)[0]!.trim())
	return v && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined
}

/** id.example.com → https://example.com: where the SSO's people come from.
 *  ponytail: drops the first label, wrong for public suffixes like co.uk; the
 *  setting overrides it. */
export function homeFromIssuer(issuer: string): string | undefined {
	const host = new URL(issuer).hostname
	const labels = host.split('.')
	return labels.length > 2 && !/^\d+$/.test(labels.at(-1)!) ? `https://${labels.slice(1).join('.')}` : undefined
}

async function ssoBrand(): Promise<NonNullable<typeof cached>> {
	if (cached && Date.now() - cached.at < HOUR) return cached
	const cfg = oidcConfig()
	const next: NonNullable<typeof cached> = { at: Date.now(), brand: {} }
	if (cfg) {
		const origin = new URL(cfg.issuer).origin
		next.brand.home = homeFromIssuer(cfg.issuer)
		try {
			// authentik answers this without a session (its login page needs it); another SSO 404s
			const r = await fetch(`${origin}/api/v3/core/brands/current/`, { signal: AbortSignal.timeout(5000) })
			if (r.ok) {
				const b = (await r.json()) as { branding_title?: string; branding_logo?: string; branding_custom_css?: string }
				next.brand.title = b.branding_title?.slice(0, 80)
				next.brand.accent = accentFromCss(b.branding_custom_css ?? '')
				// the logo URL carries a token that expires in minutes: keep the bytes, not the URL
				const url = b.branding_logo ? new URL(b.branding_logo, origin) : undefined
				if (url?.origin === origin) { // only from the SSO itself, never a host its answer names
					const logo = await fetch(url, { signal: AbortSignal.timeout(5000) })
					const type = logo.headers.get('content-type') ?? ''
					const body = Buffer.from(await logo.arrayBuffer())
					if (logo.ok && type.startsWith('image/') && body.length < 1_000_000) next.logo = { type, body }
				}
			}
		} catch {
			// SSO down or not authentik: the neutral look, retried in an hour
		}
	}
	cached = next
	return next
}

export async function brand(): Promise<Brand> {
	const sso = await ssoBrand()
	const set = (key: string) => getSetting(key).trim() || undefined
	return {
		name: set('brandName') ?? sso.brand.title ?? NEUTRAL.name,
		accent: set('brandAccent') ?? sso.brand.accent ?? NEUTRAL.accent,
		logo: set('brandLogoUrl') ?? (sso.logo ? 'auth/brand/logo' : null),
		home: set('brandHomeUrl') ?? sso.brand.home ?? null,
		sso: oidcConfig() ? (sso.brand.title ?? 'SSO') : null
	}
}

export async function ssoLogo() {
	return (await ssoBrand()).logo
}

/** After a settings change or in tests: read the SSO again. */
export const _reset = () => void (cached = undefined)
