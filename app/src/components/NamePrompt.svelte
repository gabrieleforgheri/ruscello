<script lang="ts">
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { toast } from '../lib/toast.svelte.ts'
	/* Un nome da scrivere: nuova playlist, rinomina. */
	let { title, initial = '', confirm, onsave }: { title: string; initial?: string; confirm: string; onsave: (name: string) => void | Promise<void> } = $props()
	// svelte-ignore state_referenced_locally
	let name = $state(initial)
	let busy = $state(false)
	let input: HTMLInputElement

	$effect(() => {
		// la tastiera sale solo se il fuoco arriva subito
		input.focus()
		input.select()
	})

	async function submit(e: Event) {
		e.preventDefault()
		if (!name.trim() || busy) return
		busy = true
		try {
			await onsave(name.trim())
		} catch {
			// senza rete il tasto non faceva niente, in silenzio
			toast(t('Non è stato possibile salvare'))
		} finally {
			busy = false
		}
	}
</script>

<form class="prompt sheet-head" onsubmit={submit}>
	<h3>{title}</h3>
	<input bind:this={input} bind:value={name} maxlength="100" enterkeyhint="done" />
	<div class="buttons">
		<button type="button" class="ghost" onclick={closeSheet}>{t('Annulla')}</button>
		<button type="submit" class="ok press-soft" disabled={!name.trim() || busy}>{confirm}</button>
	</div>
</form>

<style>
	.prompt { padding: 12px 24px 24px; text-align: center; }
	h3 { font-size: 20px; font-weight: 700; margin-bottom: 20px; }
	input { width: 100%; background: none; border: 0; border-bottom: 1px solid var(--text-2); color: var(--text); font: inherit; font-size: 24px; font-weight: 700; text-align: center; padding: 8px 0; outline: none; -webkit-user-select: text; user-select: text; }
	input:focus { border-color: var(--text); }
	.buttons { display: flex; justify-content: center; gap: 12px; margin-top: 28px; }
	.ghost, .ok { font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 999px; }
	.ghost { border: 1px solid rgb(255 255 255 / 0.5); }
	.ok { background: var(--accent-bright); color: #000; }
	.ok:disabled { opacity: 0.5; }
</style>
