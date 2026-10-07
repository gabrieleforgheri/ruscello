<script lang="ts">
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import { macSafari } from '../lib/install.svelte.ts'

	/* "Aggiungi alla schermata Home": su iPhone non c'e' un bottone Installa,
	 * si fa dal menu Condividi di Safari. Su Android c'e', e lo usiamo. */
	let { prompt }: { prompt?: { prompt: () => Promise<unknown> } } = $props()
	const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
</script>

<div class="install sheet-head">
	<img src="/brand/icon-192.png" alt="" />
	<h3>{t('Installa yG Music')}</h3>
	<p>{macSafari ? t('Aprila dal Dock: una finestra sua, senza la barra del browser, come un’app del Mac.') : t('Aprila dalla schermata Home: tutto schermo, musica anche a schermo spento, e senza la barra del browser.')}</p>
	{#if prompt}
		<button class="ok press-soft" onclick={async () => (await prompt.prompt(), closeSheet())}>{t('Installa')}</button>
	{:else if ios}
		<ol>
			<li><span class="n">1</span>{t('Tocca')} <span class="ic"><Icon name="share" size={18} /></span> {t('Condividi, nella barra di Safari')}</li>
			<li><span class="n">2</span>{t('Scorri e tocca “Aggiungi alla schermata Home”')}</li>
			<li><span class="n">3</span>{t('Tocca “Aggiungi”, poi apri yG Music dalla Home')}</li>
		</ol>
		<p class="small">{t('La prima volta chiede di nuovo il login di yrb4g.com: l’app installata non vede i cookie di Safari.')}</p>
	{:else if macSafari}
		<ol>
			<li><span class="n">1</span><span class="tx">{t('Nella barra dei menu in alto apri “File”')}</span></li>
			<li><span class="n">2</span><span class="tx">{t('Scegli “Aggiungi al Dock…”, poi “Aggiungi”')}</span></li>
			<li><span class="n">3</span><span class="tx">{t('Apri yG Music dal Dock o dal Launchpad, come le altre app')}</span></li>
		</ol>
	{:else}
		<p class="small">{t('Dal menu del browser scegli “Installa app” o “Aggiungi a schermata Home”.')}</p>
	{/if}
	<button class="later" onclick={closeSheet}>{t('Non ora')}</button>
</div>

<style>
	.install { padding: 8px 24px 16px; text-align: center; }
	img { width: 72px; height: 72px; border-radius: 16px; margin: 4px auto 12px; }
	h3 { font-size: 20px; font-weight: 700; }
	p { font-size: 14px; color: var(--text-2); margin-top: 8px; }
	ol { list-style: none; padding: 0; margin: 20px 0 0; text-align: left; }
	li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 0; font-size: 15px; }
	.n { width: 24px; height: 24px; border-radius: 50%; background: var(--accent); color: #000; font-size: 13px; font-weight: 700; display: grid; place-items: center; flex: none; }
	.ic { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; background: var(--surface-highlight); color: #0a84ff; }
	.small { font-size: 12px; }
	.tx { flex: 1; min-width: 0; }
	.ok { margin-top: 20px; background: var(--accent-bright); color: #000; font-weight: 700; padding: 13px 32px; border-radius: 999px; }
	.later { display: block; margin: 16px auto 0; font-size: 14px; color: var(--text-2); }
</style>
