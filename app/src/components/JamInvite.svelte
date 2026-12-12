<script lang="ts">
	import { encode } from 'uqr'
	import { inviteLink, jam } from '../lib/jam.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'

	/* "Invite", like Spotify's: a QR code to scan and "Share link". */
	const url = inviteLink()
	const qr = encode(url, { border: 2 })
	const size = qr.size
	const path = qr.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')

	async function share() {
		const text = t('Unisciti alla mia Jam su yG Music')
		if ('share' in navigator && matchMedia('(pointer: coarse)').matches) return navigator.share({ title: 'Jam', text, url }).catch(() => {})
		await navigator.clipboard.writeText(url).then(() => toast(t('Link copiato')), () => toast(t('Non è stato possibile copiare il link')))
	}
</script>

<div class="invite">
	<h3>{t('Invita alla Jam')}</h3>
	<p>{t('Chi ha il link o inquadra il codice può entrare, anche senza account. La Jam finisce quando la termini, o entro {0}.', new Date(jam.view?.ends ?? Date.now()).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' }))}</p>
	<svg class="qr" viewBox="0 0 {size} {size}" role="img" aria-label={t('Codice QR della Jam')} shape-rendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" /></svg>
	<button class="share press" onclick={share}>{t('Condividi link')}</button>
</div>

<style>
	.invite { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 8px 24px 28px; text-align: center; }
	h3 { margin: 0; font-size: 22px; font-weight: 800; }
	p { margin: 0; font-size: 13px; color: var(--text-2); max-width: 320px; }
	.qr { width: min(240px, 70vw); border-radius: 12px; }
	.share { padding: 12px 32px; border-radius: 999px; background: var(--accent); color: #000; font-weight: 800; }
</style>
