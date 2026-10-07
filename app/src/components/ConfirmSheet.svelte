<script lang="ts">
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	/* Una domanda con due risposte, per le azioni che non si annullano. */
	let { title, text, confirm, onconfirm, cancel, oncancel }: { title: string; text?: string; confirm: string; onconfirm: () => void | Promise<void>; cancel?: string; oncancel?: () => void } = $props()
	let busy = $state(false)
</script>

<div class="confirm sheet-head">
	<h3>{title}</h3>
	{#if text}<p>{text}</p>{/if}
	<div class="buttons">
		<button class="ghost" onclick={oncancel ?? closeSheet}>{cancel ?? t('Annulla')}</button>
		<button class="ok press-soft" disabled={busy} onclick={async () => ((busy = true), await onconfirm(), (busy = false))}>{confirm}</button>
	</div>
</div>

<style>
	.confirm { padding: 12px 24px 24px; text-align: center; }
	h3 { font-size: 18px; font-weight: 700; }
	p { color: var(--text-2); font-size: 14px; margin-top: 8px; }
	.buttons { display: flex; justify-content: center; gap: 12px; margin-top: 24px; }
	.ghost, .ok { font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 999px; }
	.ghost { border: 1px solid rgb(255 255 255 / 0.5); }
	.ok { background: #fff; color: #000; }
</style>
