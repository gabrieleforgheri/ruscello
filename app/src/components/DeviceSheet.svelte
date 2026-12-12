<script lang="ts">
	import { connect, thisDevice, transferTo, command } from '../lib/connect.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { go, whenClosed } from '../lib/router.svelte.ts'
	import { togglePanel } from '../lib/layout.svelte.ts'
	import { jam, showJam, startJam } from '../lib/jam.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon, { type IconName } from './Icon.svelte'
	import JamInvite from './JamInvite.svelte'

	/* "Connetti a un dispositivo", come Spotify Connect: in cima il dispositivo attuale con "Avvia
	 * una Jam" (o la Jam in corso), sotto gli altri aperti con lo stesso account. Un tocco su un
	 * altro gli passa la musica, su questo la prende. AirPlay, dove c'e' (Safari), e il volume di
	 * un computer comandato da qui. embedded: nel pannello a destra del computer. */
	let { embedded = false }: { embedded?: boolean } = $props()
	const icon = (kind: string): IconName => (kind === 'phone' ? 'phone' : kind === 'tablet' ? 'tablet' : 'laptop')
	const remote = $derived(connect.devices.find((d) => d.id === player.remote?.id))
	const current = $derived(player.remote && remote ? remote : thisDevice)
	const others = $derived(connect.devices.filter((d) => d.id !== current.id))
	let vol = $state(0)
	$effect(() => {
		vol = Math.round((remote?.status?.volume ?? 1) * 100)
	})
	let volTimer: ReturnType<typeof setTimeout>

	function pick(id: string) {
		if (!embedded) closeSheet()
		if (id === thisDevice.id) {
			if (player.remote) player.playHere()
			return
		}
		if (connect.active === id) return
		if (player.current) transferTo(id)
	}
	// the sheet's "back" first, then the Jam's view: otherwise that back would close the view
	function openJam(invite = false) {
		if (!embedded) closeSheet()
		whenClosed(() => (showJam(), invite && openSheet(JamInvite, {})))
	}
	async function start() {
		if (await startJam()) openJam(true)
	}
</script>

<div class="devices" class:embedded>
	<div class="sheet-head">
		<h3>{embedded ? t('Connetti') : t('Connetti a un dispositivo')}</h3>
		{#if embedded}<button class="close" onclick={() => togglePanel('devices')} aria-label={t('Chiudi')}><Icon name="close" size={18} weight={2.2} /></button>{/if}
	</div>
	<div class="list">
		<!-- like Spotify: the current device in a card, with "Start a Jam" (or the Jam going on) -->
		<section class="current">
			<div class="cur">
				<Icon name={icon(current.kind)} size={26} weight={1.7} />
				<span class="text"><b>{t('Dispositivo attuale')}</b><span class="sub ellipsis">{current.id === thisDevice.id ? t('Questo dispositivo') : current.name}</span></span>
			</div>
			{#if remote && remote.kind === 'computer'}
				<label class="vol">
					<Icon name="speaker" size={18} weight={1.6} />
					<input type="range" min="0" max="100" bind:value={vol} oninput={() => { clearTimeout(volTimer); volTimer = setTimeout(() => command(remote.id, 'volume', vol / 100), 150) }} aria-label={t('Volume')} />
				</label>
			{/if}
			<hr />
			{#if jam.view}
				<button class="jam press" onclick={() => openJam()}>
					<span class="faces">{#each jam.view.people.slice(0, 3) as p (p.id)}{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}{/each}</span>
					{jam.mode === 'host' ? t('La tua Jam') : t('Jam di {0}', jam.view.host.name)}
				</button>
			{:else}
				<button class="jam press" onclick={start}><Icon name="jam" size={16} weight={2} />{t('Avvia una Jam')}</button>
			{/if}
		</section>

		{#if connect.enabled}
			{#if others.length || current.id !== thisDevice.id}
				<h4>{t('Seleziona un dispositivo')}</h4>
				{#if current.id !== thisDevice.id}
					<button class="row" onclick={() => pick(thisDevice.id)}>
						<Icon name={icon(thisDevice.kind)} size={24} weight={1.6} />
						<span class="text"><span class="name ellipsis">{thisDevice.name}</span><span class="sub">{t('Questo dispositivo')}</span></span>
					</button>
				{/if}
				{#each others as d (d.id)}
					<button class="row" onclick={() => pick(d.id)}>
						<Icon name={icon(d.kind)} size={24} weight={1.6} />
						<span class="text">
							<span class="name ellipsis">{d.name}</span>
							<span class="sub ellipsis">{d.status?.song ? `${d.status.song.title} • ${d.status.song.artist ?? ''}` : t('Pronto')}</span>
						</span>
					</button>
				{/each}
			{:else}
				<h4>{t('Nessun altro dispositivo trovato')}</h4>
				<div class="tip"><Icon name="connect" size={26} weight={1.5} /><span class="text"><span class="name">{t('Apri yG Music su un altro dispositivo')}</span><span class="sub">{t('Comparirà qui da solo, e potrai passargli la musica.')}</span></span></div>
				<div class="tip"><Icon name="artist" size={26} weight={1.5} /><span class="text"><span class="name">{t('Usa lo stesso account')}</span><span class="sub">{t("Qui compaiono i dispositivi dove sei entrato con il tuo yG Account.")}</span></span></div>
			{/if}
		{:else}
			<p class="hint">{t('Il controllo da altri dispositivi è spento.')} <button class="link" onclick={() => (closeSheet(), go({ name: 'settings' }))}>{t('Impostazioni')}</button></p>
		{/if}
		{#if player.airplay}
			<button class="row" onclick={() => (closeSheet(), player.showAirPlay())}>
				<Icon name="airplay" size={24} weight={1.6} />
				<span class="text"><span class="name">AirPlay</span><span class="sub">{t('Altoparlanti e TV vicini')}</span></span>
			</button>
		{/if}
	</div>
</div>

<style>
	.sheet-head { padding: 6px 20px 12px; display: flex; align-items: center; justify-content: space-between; }
	h3 { font-size: 20px; font-weight: 700; }
	.embedded { height: 100%; overflow-y: auto; background: var(--base); border-radius: 8px; }
	.embedded .sheet-head { padding: 20px 16px 12px; }
	.embedded h3 { font-size: 16px; }
	.close { color: var(--text-2); width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; }
	.close:hover { color: var(--text); background: rgb(255 255 255 / 0.08); }
	.list { overflow-y: auto; padding: 0 8px 16px; }
	.current { padding: 16px; border-radius: 10px; background: linear-gradient(160deg, rgb(255 255 255 / 0.1), rgb(255 255 255 / 0.05)); }
	.cur { display: flex; align-items: center; gap: 14px; color: var(--accent); }
	.cur b { font-size: 20px; font-weight: 800; color: var(--text); }
	hr { border: 0; border-top: 1px solid rgb(255 255 255 / 0.12); margin: 14px 0; }
	.jam { display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border-radius: 999px; background: var(--accent); color: #000; font-size: 14px; font-weight: 700; }
	.faces { display: flex; }
	.faces img, .faces i { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; display: grid; place-items: center; background: #535353; color: #fff; font-weight: 700; font-size: 10px; line-height: 1; font-style: normal; box-shadow: 0 0 0 2px var(--accent); }
	.faces > :nth-child(n + 2) { margin-left: -5px; }
	h4 { font-size: 16px; font-weight: 700; padding: 22px 12px 8px; }
	.row { width: 100%; display: flex; align-items: center; gap: 16px; padding: 12px; border-radius: 8px; text-align: left; color: var(--text); }
	.row:hover { background: rgb(255 255 255 / 0.06); }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.name { font-size: 16px; font-weight: 600; }
	.sub { font-size: 13px; color: var(--text-2); }
	.tip { display: flex; align-items: flex-start; gap: 16px; padding: 12px; color: var(--text); }
	.tip :global(svg) { margin-top: 2px; color: var(--text-2); }
	.tip .name { font-weight: 400; }
	.vol { display: flex; align-items: center; gap: 12px; padding: 12px 0 0 40px; color: var(--text-2); }
	.vol input { flex: 1; accent-color: var(--accent); }
	.hint { padding: 12px; font-size: 13px; color: var(--text-2); }
	.link { color: var(--text); text-decoration: underline; font-size: 13px; }
</style>
