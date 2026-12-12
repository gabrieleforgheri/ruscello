<script lang="ts">
	import { jam, jamInfo, joinJam } from '../lib/jam.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from '../components/Icon.svelte'

	/* A Jam link (/app/jam/<id>) opened by a Ruscello user, like Spotify's "Join Jam": who hosts,
	 * "Listen remotely" or "In person", "Join". */
	let { id }: { id: string } = $props()
	const info = $derived(jamInfo(id))
	let mode = $state<'remote' | 'person'>('remote')
	let busy = $state(false)

	async function join() {
		busy = true
		if (await joinJam(id, mode)) go({ name: 'home' })
		busy = false
	}
</script>

<div class="page">
	{#await info}
		<span class="spinner"></span>
	{:then i}
		{#if !i}
			<h1>{t('Questa Jam è finita')}</h1>
			<p>{t('Chiedi un link nuovo a chi la ospita.')}</p>
		{:else if i.mode || jam.id === id}
			<h1>{t('Sei già nella Jam di {0}', i.host.name)}</h1>
			<button class="go press" onclick={() => go({ name: 'home' })}>{t('Vai alla Home')}</button>
		{:else}
			<div class="faces">
				{#each [i.host, me] as p, k (k)}{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}{/each}
			</div>
			<h1>{t('Unirti alla Jam di {0}?', i.host.name)}</h1>
			<p class="where"><Icon name="connect" size={15} weight={1.8} />{mode === 'remote' ? t('Ascolti su questo dispositivo') : t('Ascolti sul dispositivo di {0}', i.host.name)}</p>
			<div class="modes" role="radiogroup">
				<button role="radio" aria-checked={mode === 'remote'} class:sel={mode === 'remote'} onclick={() => (mode = 'remote')}>
					<b>{t('A distanza')}</b><small>{t('La musica suona su questo dispositivo, in sincrono con la Jam.')}</small>
				</button>
				<button role="radio" aria-checked={mode === 'person'} class:sel={mode === 'person'} onclick={() => (mode = 'person')}>
					<b>{t('Di persona')}</b><small>{t('Siete nello stesso posto: suona solo da chi ospita.')}</small>
				</button>
			</div>
			<button class="go press" disabled={busy} onclick={join}>{t('Unisciti')}</button>
			<button class="later" onclick={() => go({ name: 'home' })}>{t('Non ora')}</button>
			<p class="note">{t('Chi è nella Jam vedrà il tuo nome utente, la foto del profilo e i brani che aggiungi.')}</p>
		{/if}
	{/await}
</div>

<style>
	.page { min-height: 75vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 40px 24px; text-align: center; }
	.faces { display: flex; margin-bottom: 8px; }
	.where { display: flex; align-items: center; gap: 6px; color: var(--accent); font-size: 14px; font-weight: 600; }
	.later { font-weight: 700; color: var(--text); padding: 6px; }
	.note { font-size: 12px; max-width: 300px; margin-top: 8px; }
	.faces img, .faces i { width: 64px; height: 64px; border-radius: 50%; object-fit: cover; background: #535353; display: grid; place-items: center; font-weight: 800; font-size: 34px; line-height: 1; font-style: normal; box-shadow: 0 0 0 4px var(--bg, #121212); }
	.faces > * + * { margin-left: -20px; }
	h1 { margin: 0; font-size: 22px; font-weight: 800; }
	p { margin: 0; color: var(--text-2); max-width: 340px; }
	.modes { display: grid; gap: 10px; width: 100%; max-width: 360px; margin-top: 8px; }
	.modes button { display: flex; flex-direction: column; gap: 2px; padding: 12px 16px; border-radius: 10px; background: rgb(255 255 255 / 0.07); border: 2px solid transparent; text-align: left; color: var(--text); }
	.modes button.sel { border-color: var(--accent); }
	.modes small { color: var(--text-2); font-size: 12px; }
	.go { margin-top: 10px; padding: 12px 36px; border-radius: 999px; background: var(--accent); color: #000; font-weight: 800; }
</style>
