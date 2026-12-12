<script lang="ts">
	import { jam, leaveJam, setAllow } from '../lib/jam.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { thisDevice } from '../lib/connect.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import JamInvite from './JamInvite.svelte'
	import JamPeople from './JamPeople.svelte'

	/* The top of the queue inside a Jam, like Spotify's: where it plays, "{host}'s Jam", the faces
	 * (who is in it), "Invite", "Leave" or "End", and the host's "Let others change what's playing". */
	const host = $derived(jam.mode === 'host')
	const where = $derived(jam.mode === 'remote' ? thisDevice.name : host ? thisDevice.name : t('Dispositivo di {0}', jam.view?.host.name ?? ''))
</script>

{#if jam.view}
	<section class="jam">
		<p class="where"><Icon name="connect" size={13} weight={1.8} />{where}</p>
		<h2>{host ? t('La tua Jam') : t('Jam di {0}', jam.view.host.name)}</h2>
		<div class="pills">
			<button class="faces press" onclick={() => openSheet(JamPeople, {})} aria-label={t('Persone nella Jam')}>
				{#each jam.view.people.slice(0, 3) as p (p.id)}
					{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}
				{/each}
				{#if jam.view.people.length > 3}<span class="more">+{jam.view.people.length - 3}</span>{/if}
			</button>
			<button class="pill press" onclick={() => openSheet(JamInvite, {})}>{t('Invita')}</button>
			<button class="pill press" onclick={leaveJam}>{host ? t('Termina') : t('Esci')}</button>
		</div>
		{#if host}
			<button class="allow" role="switch" aria-checked={jam.view.allow} onclick={() => setAllow(!jam.view!.allow)}>
				<span>{t('Consenti agli altri di cambiare ciò che è in riproduzione')}</span>
				<span class="switch" class:on={jam.view.allow}></span>
			</button>
		{/if}
	</section>
{/if}

<style>
	.jam { padding: 0 var(--pad) 8px; }
	.where { display: flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600; color: var(--accent); }
	h2 { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; margin-top: 6px; }
	.pills { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
	.faces { display: flex; align-items: center; padding: 3px 8px 3px 3px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.4); }
	.faces img, .faces i { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; display: grid; place-items: center; background: #535353; font-weight: 700; font-size: 11px; line-height: 1; font-style: normal; box-shadow: 0 0 0 2px var(--base); }
	.faces > :nth-child(n + 2) { margin-left: -6px; }
	.more { font-size: 12px; font-weight: 700; margin-left: 4px; }
	.pill { padding: 6px 14px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.4); font-size: 13px; font-weight: 700; color: var(--text); }
	.allow { width: 100%; display: flex; align-items: center; gap: 14px; padding: 16px 0 4px; text-align: left; color: var(--text-2); font-size: 14px; }
	.allow > span:first-child { flex: 1; }
	.switch { width: 40px; height: 24px; border-radius: 12px; background: #535353; position: relative; flex: none; transition: background 0.2s; }
	.switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform 0.2s; }
	.switch.on { background: var(--accent); }
	.switch.on::after { transform: translateX(16px); }
</style>
