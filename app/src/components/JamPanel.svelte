<script lang="ts">
	import { jam, leaveJam, removePerson, setAllow, startJam } from '../lib/jam.svelte.ts'
	import { openSheet, closeSheet } from '../lib/sheet.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import JamInvite from './JamInvite.svelte'

	/* The Jam in "Connect to a device", like Spotify's: "Start a Jam" when there is none; inside
	 * one, who is there, "Invite", the host's "Let others change what's playing", remove, end. */
	const host = $derived(jam.mode === 'host')
	let menu = $state<string>()

	async function start() {
		if (await startJam()) openSheet(JamInvite, {})
	}
</script>

{#if !jam.id}
	<button class="start press" onclick={start}>
		<span class="ic"><Icon name="jam" size={22} weight={1.7} /></span>
		<span class="text"><b>{t('Avvia una Jam')}</b><small>{t('Ascoltate insieme, ovunque siate. Tutti possono aggiungere brani.')}</small></span>
	</button>
{:else if jam.view}
	<section class="jam">
		<header>
			<div class="title"><Icon name="jam" size={22} weight={1.8} /><h4>Jam</h4></div>
			<p>{host ? t('Stai ospitando una Jam') : t('Jam di {0}', jam.view.host.name)}{jam.mode === 'remote' ? ` · ${t('A distanza')}` : jam.mode === 'person' ? ` · ${t('Di persona')}` : ''}</p>
		</header>
		<div class="faces">
			{#each jam.view.people.slice(0, 8) as p (p.id)}
				{#if p.avatar}<img src={p.avatar} alt={p.name} title={p.name} />{:else}<i title={p.name}>{p.name.slice(0, 1).toUpperCase()}</i>{/if}
			{/each}
			<button class="invite press" onclick={() => openSheet(JamInvite, {})}>{t('Invita')}</button>
		</div>
		<ul class="people">
			{#each jam.view.people as p (p.id)}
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
		{#if host}
			<button class="row" role="switch" aria-checked={jam.view.allow} onclick={() => setAllow(!jam.view!.allow)}>
				<span>{t('Consenti agli altri di cambiare ciò che è in riproduzione')}<small>{t('Spento, gli altri possono solo aggiungere brani.')}</small></span>
				<span class="switch" class:on={jam.view.allow}></span>
			</button>
		{/if}
		{#if !player.current && host}<p class="hint">{t('Fai partire un brano: chi entra lo sentirà con te.')}</p>{/if}
		<button class="leave press" onclick={() => (closeSheet(), leaveJam())}>{host ? t('Termina la Jam') : t('Esci dalla Jam')}</button>
	</section>
{/if}

<style>
	.start { width: calc(100% - 16px); margin: 0 8px 8px; display: flex; align-items: center; gap: 14px; padding: 12px; border-radius: 10px; background: rgb(255 255 255 / 0.07); text-align: left; color: var(--text); }
	.ic { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--accent); color: #000; flex: none; }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.text b { font-size: 15px; }
	.text small { font-size: 12px; color: var(--text-2); }
	.jam { margin: 0 8px 12px; padding: 16px; border-radius: 12px; background: linear-gradient(160deg, rgb(30 215 96 / 0.28), rgb(255 255 255 / 0.05) 60%); }
	header p { margin: 2px 0 0; font-size: 13px; color: var(--text-2); }
	.title { display: flex; align-items: center; gap: 8px; color: var(--accent); }
	h4 { margin: 0; font-size: 22px; font-weight: 800; color: var(--text); }
	.faces { display: flex; align-items: center; margin: 14px 0 6px; }
	.faces img, .faces i, .people img, .people i { width: 36px; height: 36px; border-radius: 50%; object-fit: cover; display: grid; place-items: center; background: #535353; font-weight: 700; font-size: 15px; line-height: 1; font-style: normal; flex: none; }
	.faces img, .faces i { box-shadow: 0 0 0 2px #1d1d1d; }
	.faces > :nth-child(n + 2):not(.invite) { margin-left: -8px; }
	.invite { margin-left: auto; padding: 8px 18px; border-radius: 999px; background: #fff; color: #000; font-weight: 700; font-size: 14px; }
	.people { list-style: none; margin: 8px 0 0; padding: 0; }
	.people li { display: flex; align-items: center; gap: 12px; padding: 8px 0; flex-wrap: wrap; }
	.dots { width: 32px; height: 32px; display: grid; place-items: center; color: var(--text-2); }
	.rm { width: 100%; padding: 10px; border-radius: 8px; background: rgb(255 255 255 / 0.08); color: #f15e6c; font-weight: 600; text-align: left; }
	.row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 12px 0; text-align: left; color: var(--text); }
	.row > span:first-child { flex: 1; display: flex; flex-direction: column; font-size: 14px; }
	.row small { font-size: 12px; color: var(--text-2); }
	.switch { width: 40px; height: 24px; border-radius: 12px; background: #535353; position: relative; flex: none; transition: background 0.2s; }
	.switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform 0.2s; }
	.switch.on { background: var(--accent); }
	.switch.on::after { transform: translateX(16px); }
	.hint { font-size: 13px; color: var(--text-2); margin: 4px 0 0; }
	.leave { width: 100%; margin-top: 12px; padding: 12px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.4); font-weight: 700; color: var(--text); }
</style>
