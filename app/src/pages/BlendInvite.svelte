<script lang="ts">
	import { acceptBlend, blendInviteOf } from '../lib/mixes.ts'
	import { library } from '../lib/library.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'

	/* The page of a Blend invite link (/app/blend/<token>): who invites, and "Accept". */
	let { token }: { token: string } = $props()
	const invite = $derived(blendInviteOf(token))
	let busy = $state(false)

	async function accept() {
		busy = true
		try {
			const id = await acceptBlend(token)
			await library.refresh()
			go({ name: 'playlist', id })
		} catch {
			toast(t('Non è stato possibile unirsi alla Blend'))
			busy = false
		}
	}
</script>

<div class="page">
	{#await invite}
		<span class="spinner"></span>
	{:then inv}
		<div class="faces">
			{#each [inv.from, me] as p, i (i)}
				{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}
			{/each}
		</div>
		{#if inv.mine}
			<h1>{t('Questo è il tuo invito')}</h1>
			<p>{t('Mandalo a un amico: la Blend nasce quando accetta.')}</p>
		{:else}
			<h1>{t('{0} ti invita in una Blend', inv.from.name)}</h1>
			<p>{t('Una playlist con i gusti di tutti e due, rifatta ogni giorno. Vedrete i brani che ascoltate di più.')}</p>
			<button class="go press" disabled={busy} onclick={accept}>{t('Unisciti')}</button>
		{/if}
	{:catch}
		<h1>{t('Invito non più valido')}</h1>
		<p>{t('Chiedi un link nuovo a chi ti ha invitato.')}</p>
	{/await}
</div>

<style>
	.page { min-height: 70vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 40px 24px; text-align: center; }
	.faces { display: flex; margin-bottom: 12px; }
	.faces img, .faces i { width: 96px; height: 96px; border-radius: 50%; object-fit: cover; background: var(--surface-highlight); display: grid; place-items: center; font-weight: 800; font-size: 36px; line-height: 1; font-style: normal; box-shadow: 0 0 0 4px var(--bg, #121212); }
	.faces > * + * { margin-left: -24px; }
	h1 { margin: 0; font-size: 26px; }
	p { margin: 0; color: var(--text-2); max-width: 340px; }
	.go { margin-top: 12px; padding: 12px 32px; border-radius: 999px; background: var(--accent, #1ed760); color: #000; font-weight: 800; }
</style>
