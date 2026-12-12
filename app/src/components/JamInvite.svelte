<script lang="ts">
	import { encode } from 'uqr'
	import { inviteLink, jam } from '../lib/jam.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* "Invite friends to your Jam", like Spotify's: "Share link" on top, then the QR code to scan. */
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
	<h3>{t('Invita amici alla tua Jam')}</h3>
	<button class="share press" onclick={share}><Icon name="share" size={18} weight={2} />{t('Condividi link')}</button>
	<hr />
	<div class="scan">
		<div class="text">
			<b>{t('Inquadra il codice QR')}</b>
			<p>{t('Fai inquadrare questo codice agli amici per farli entrare nella Jam, anche senza account.')}</p>
			<p class="ends">{t('La Jam finisce quando la termini, o entro {0}.', new Date(jam.view?.ends ?? Date.now()).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' }))}</p>
		</div>
		<svg class="qr" viewBox="0 0 {size} {size}" role="img" aria-label={t('Codice QR della Jam')} shape-rendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" /></svg>
	</div>
</div>

<style>
	.invite { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 12px 24px 28px; }
	h3 { margin: 0; font-size: 16px; font-weight: 700; }
	.share { display: flex; align-items: center; gap: 8px; padding: 12px 28px; border-radius: 999px; background: var(--accent); color: #000; font-weight: 700; }
	hr { width: 100%; border: 0; border-top: 1px solid rgb(255 255 255 / 0.12); margin: 8px 0; }
	.scan { width: 100%; display: flex; align-items: center; gap: 20px; }
	.text { flex: 1; min-width: 0; }
	b { font-size: 15px; }
	p { margin: 6px 0 0; font-size: 13px; color: var(--text-2); }
	.ends { font-size: 12px; }
	.qr { width: 132px; flex: none; border-radius: 6px; }
</style>
