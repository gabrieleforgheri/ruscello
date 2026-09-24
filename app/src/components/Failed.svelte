<script lang="ts">
	import { t } from '../lib/i18n.ts'
	/* Quando una pagina non si carica: il motivo piu' probabile e un bottone. */
	let { onretry, text }: { onretry: () => void; text?: string } = $props()
</script>

<div class="failed">
	<p class="title">{text ?? t('Qualcosa è andato storto')}</p>
	<p class="sub">{navigator.onLine ? t('Riprova fra un attimo.') : t('Non sei in linea.')}</p>
	<button class="retry press-soft" onclick={onretry}>{t('Riprova')}</button>
</div>

<style>
	.failed { padding: calc(var(--safe-top) + 120px) 36px 40px; text-align: center; }
	.title { font-size: 19px; font-weight: 700; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 8px; }
	.retry { margin-top: 20px; background: var(--accent-bright); color: #000; font-weight: 700; font-size: 13px; padding: 13px 26px; border-radius: 999px; }
</style>
