<script lang="ts">
	import { connect, thisDevice, transferTo, command } from '../lib/connect.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon, { type IconName } from './Icon.svelte'
	import JamPanel from './JamPanel.svelte'

	/* "Connetti a un dispositivo", come Spotify Connect: questo dispositivo e
	 * gli altri aperti con lo stesso account; quello che suona e' verde. Un
	 * tocco su un altro gli passa la musica, su questo la prende. AirPlay,
	 * dove c'e' (Safari), e il volume di un computer comandato da qui. */
	const icon = (kind: string): IconName => (kind === 'phone' ? 'phone' : kind === 'tablet' ? 'tablet' : 'laptop')
	const hereActive = $derived(!player.remote && player.playing)
	const remote = $derived(connect.devices.find((d) => d.id === player.remote?.id))
	let vol = $state(0)
	$effect(() => {
		vol = Math.round((remote?.status?.volume ?? 1) * 100)
	})
	let volTimer: ReturnType<typeof setTimeout>

	function pick(id: string) {
		closeSheet()
		if (id === thisDevice.id) {
			if (player.remote) player.playHere()
			return
		}
		if (connect.active === id) return
		if (player.current) transferTo(id)
	}
</script>

<div class="sheet-head"><h3>{t('Connetti a un dispositivo')}</h3></div>
<JamPanel />
<div class="list">
	<button class="row" class:on={hereActive} onclick={() => pick(thisDevice.id)}>
		<Icon name={hereActive ? 'volume' : icon(thisDevice.kind)} size={24} weight={1.6} />
		<span class="text"><span class="name ellipsis">{thisDevice.name}</span><span class="sub">{t('Questo dispositivo')}</span></span>
	</button>
	{#if connect.enabled}
		{#each connect.devices as d (d.id)}
			{@const on = connect.active === d.id && d.status?.playing}
			<button class="row" class:on onclick={() => pick(d.id)}>
				<Icon name={on ? 'volume' : icon(d.kind)} size={24} weight={1.6} />
				<span class="text">
					<span class="name ellipsis">{d.name}</span>
					<span class="sub ellipsis">{d.status?.song ? `${d.status.song.title} • ${d.status.song.artist ?? ''}` : t('Pronto')}</span>
				</span>
			</button>
		{/each}
		{#if remote && remote.kind === 'computer'}
			<label class="vol">
				<Icon name="volume" size={18} />
				<input type="range" min="0" max="100" bind:value={vol} oninput={() => { clearTimeout(volTimer); volTimer = setTimeout(() => command(remote.id, 'volume', vol / 100), 150) }} aria-label={t('Volume')} />
			</label>
		{/if}
		{#if !connect.devices.length}
			<p class="hint">{t('Apri yG Music su un altro dispositivo con lo stesso account: comparirà qui, e potrai passargli la musica.')}</p>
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

<style>
	.sheet-head { padding: 6px 20px 12px; }
	h3 { font-size: 20px; font-weight: 700; }
	.list { overflow-y: auto; padding: 0 8px 16px; }
	.row { width: 100%; display: flex; align-items: center; gap: 16px; padding: 12px; border-radius: 8px; text-align: left; color: var(--text); }
	.row:hover { background: rgb(255 255 255 / 0.06); }
	.row.on { color: var(--accent); background: rgb(255 255 255 / 0.06); }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.name { font-size: 16px; font-weight: 600; }
	.sub { font-size: 13px; color: var(--text-2); }
	.vol { display: flex; align-items: center; gap: 12px; padding: 8px 12px 12px 52px; color: var(--text-2); }
	.vol input { flex: 1; accent-color: var(--accent); }
	.hint { padding: 12px; font-size: 13px; color: var(--text-2); }
	.link { color: var(--text); text-decoration: underline; font-size: 13px; }
</style>
