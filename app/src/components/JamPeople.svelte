<script lang="ts">
	import { jam, removePerson } from '../lib/jam.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* Who is in the Jam (the faces in its view): the host may remove anyone. */
	const host = $derived(jam.mode === 'host')
	let menu = $state<string>()
</script>

<div class="sheet-head"><h3>{t('Persone nella Jam')}</h3></div>
<ul>
	{#each jam.view?.people ?? [] as p (p.id)}
		<li>
			{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}
			<span class="text"><b class="ellipsis">{p.name}{p.id === jam.me ? ` (${t('tu')})` : ''}</b><small>{p.mode === 'host' ? t('Ospita') : p.guest ? t('Ospite senza account') : p.mode === 'remote' ? t('A distanza') : t('Di persona')}</small></span>
			{#if host && p.mode !== 'host'}
				<button class="dots" onclick={() => (menu = menu === p.id ? undefined : p.id)} aria-label={t('Altro')}><Icon name="more" size={18} /></button>
				{#if menu === p.id}<button class="rm press" onclick={() => (removePerson(p.id), (menu = undefined))}>{t('Rimuovi dalla Jam')}</button>{/if}
			{/if}
		</li>
	{/each}
</ul>

<style>
	.sheet-head { padding: 6px 20px 8px; }
	h3 { font-size: 20px; font-weight: 700; }
	ul { list-style: none; margin: 0; padding: 0 20px 20px; }
	li { display: flex; align-items: center; gap: 12px; padding: 8px 0; flex-wrap: wrap; }
	img, i { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; display: grid; place-items: center; background: #535353; font-weight: 700; font-size: 16px; line-height: 1; font-style: normal; flex: none; }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.text small { font-size: 13px; color: var(--text-2); }
	.dots { width: 32px; height: 32px; display: grid; place-items: center; color: var(--text-2); }
	.rm { width: 100%; padding: 10px; border-radius: 8px; background: rgb(255 255 255 / 0.08); color: #f15e6c; font-weight: 600; text-align: left; }
</style>
