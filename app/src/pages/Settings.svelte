<script lang="ts">
	import { crossfadeOk } from '../lib/crossfade.ts'
	import { settings, saveSettings, onWifi, type Quality } from '../lib/settings.svelte.ts'
	import type { Loudness } from '../lib/normalize.ts'
	import { downloads, usage } from '../lib/offline.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { explicit, setExplicit } from '../lib/explicit.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import SortSheet from '../components/SortSheet.svelte'
	import ConfirmSheet from '../components/ConfirmSheet.svelte'
	import Icon from '../components/Icon.svelte'
	import HiddenSongs from '../components/HiddenSongs.svelte'
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { signOut } from '../lib/prefetch.ts'
	import { connect, thisDevice, setConnectEnabled, renameDevice } from '../lib/connect.svelte.ts'

	/* Impostazioni (SettingsView.swift): qualita' audio, spazio e download,
	 * i collegamenti all'area personale di yrb4g.com, i crediti. */
	const LABELS: Record<Quality, string> = {
		auto: t('Automatica'),
		normal: t('Normale (128 kbit/s)'),
		high: t('Alta (320 kbit/s)'),
		lossless: t('Senza perdita (FLAC)')
	}
	const OPTIONS = Object.entries(LABELS) as [Quality, string][]
	let space = $state<{ used: number; quota: number }>()
	usage().then((u) => (space = u))
	const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`)

	function choose(key: 'wifi' | 'cell' | 'download', title: string) {
		openSheet(SortSheet, { title, options: OPTIONS, selected: settings[key], onselect: (v: string) => ((settings[key] = v as Quality), saveSettings()) })
	}
	const aheadLabel = (n: number) => (n ? tn(n, '1 brano', '{0} brani') : t('Nessuno'))
	const AHEAD = [0, 1, 2, 3].map((n) => [String(n), aheadLabel(n)] as [string, string])
	function chooseAhead(key: 'aheadWifi' | 'aheadCell', title: string) {
		openSheet(SortSheet, { title, options: AHEAD, selected: String(settings[key]), onselect: (v: string) => ((settings[key] = Number(v)), saveSettings()) })
	}
	// volume normalization: not on iPhone/iPad, where the page cannot change the volume
	const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
	const LEVELS: [Loudness, string][] = [['loud', t('Forte')], ['normal', t('Normale')], ['quiet', t('Basso')]]
	const chooseLevel = () => openSheet(SortSheet, { title: t('Livello del volume'), options: LEVELS, selected: settings.loudness, onselect: (v: string) => ((settings.loudness = v as Loudness), saveSettings()) })
	function clear() {
		openSheet(ConfirmSheet, {
			title: t('Rimuovere tutti i download?'),
			text: t('I brani resteranno ascoltabili in streaming.'),
			confirm: t('Rimuovi'),
			onconfirm: async () => {
				await downloads.clearAll()
				space = await usage()
				toast(t('Download rimossi'))
				closeSheet()
			}
		})
	}
	const APP = 'https://github.com/fredric27/navify'
	let busy = $state(false)
	async function toggleExplicit() {
		busy = true
		try {
			await setExplicit(!explicit.on)
		} catch {
			toast(t('Non è stato possibile salvare'))
		}
		busy = false
	}
	async function toggleConnect() {
		busy = true
		try {
			await setConnectEnabled(!connect.enabled)
			toast(connect.enabled ? t('Controllo da altri dispositivi acceso') : t('Controllo da altri dispositivi spento'))
		} catch {
			toast(t('Non è stato possibile salvare'))
		}
		busy = false
	}
</script>

<TopBar title={t('Impostazioni')} />
<div class="page">
	<h1>{t('Impostazioni')}</h1>

	<h2>{t('Account')}</h2>
	<div class="row"><span>{t('Nome utente')}</span><span class="v">{me.name}</span></div>
	<a class="row link" href="https://yrb4g.com/account/musica" target="_blank" rel="noopener"><span>{t('Password per le app')}</span><Icon name="external" size={18} /></a>
	<a class="row link" href="https://yrb4g.com/account/musica#importa" target="_blank" rel="noopener"><span>{t('Importa playlist da altri servizi')}</span><Icon name="external" size={18} /></a>
	<a class="row link" href="https://yrb4g.com/account" target="_blank" rel="noopener"><span>{t('La tua area personale su yrb4g.com')}</span><Icon name="external" size={18} /></a>

	<h2>{t('Dispositivi')}</h2>
	<!-- Connect: vale per tutti i dispositivi dell'utente (sul server, src/connect.ts) -->
	<button class="row" onclick={toggleConnect} disabled={busy} role="switch" aria-checked={connect.enabled}>
		<span>{t('Controlla la musica da altri dispositivi')}<small>{t('Su tutti i tuoi dispositivi: vedi dove suona la musica, comandala e passala da uno all’altro.')}</small></span>
		<span class="switch" class:on={connect.enabled}></span>
	</button>
	<label class="row">
		<span>{t('Nome di questo dispositivo')}</span>
		<input class="name" value={thisDevice.name} maxlength="60" onchange={(e) => (renameDevice(e.currentTarget.value), toast(t('Nome salvato')))} />
	</label>

	<h2>{t('Riproduzione')}</h2>
	<button class="row" onclick={() => ((settings.autoplay = !settings.autoplay), saveSettings())} role="switch" aria-checked={settings.autoplay}>
		<span>{t('Riproduzione automatica')}<small>{t('Quando la coda finisce, continua con brani simili. Su questo dispositivo.')}</small></span>
		<span class="switch" class:on={settings.autoplay}></span>
	</button>

	<!-- Crossfade like Spotify: a switch, then the seconds 1–12 (default 5); not on the iPhone web app -->
	{#if crossfadeOk}
		<button class="row" onclick={() => ((settings.crossfade = settings.crossfade ? 0 : 5), saveSettings())} role="switch" aria-checked={settings.crossfade > 0}>
			<span>{t('Dissolvenza incrociata tra i brani')}<small>{t('La fine di un brano sfuma nell’inizio del successivo. Su questo dispositivo.')}</small></span>
			<span class="switch" class:on={settings.crossfade > 0}></span>
		</button>
		{#if settings.crossfade}
			<label class="row fade">
				<span class="v">1 s</span>
				<input type="range" min="1" max="12" step="1" value={settings.crossfade} style:--p="{((settings.crossfade - 1) / 11) * 100}%" oninput={(e) => (settings.crossfade = Number(e.currentTarget.value))} onchange={saveSettings} aria-label={t('Secondi di dissolvenza')} />
				<span class="v">12 s</span>
				<b>{settings.crossfade} s</b>
			</label>
		{/if}
	{/if}
	{#if !ios}
		<button class="row" onclick={() => ((settings.normalize = !settings.normalize), saveSettings())} role="switch" aria-checked={settings.normalize}>
			<span>{t('Normalizza il volume')}<small>{t('Tutti i brani allo stesso volume. Su questo dispositivo.')}</small></span>
			<span class="switch" class:on={settings.normalize}></span>
		</button>
		{#if settings.normalize}
			<button class="row" onclick={chooseLevel}><span>{t('Livello del volume')}</span><span class="v">{LEVELS.find(([l]) => l === settings.loudness)?.[1]}</span></button>
		{/if}
	{/if}
	<button class="row" onclick={toggleExplicit} disabled={busy} role="switch" aria-checked={explicit.on}>
		<span>{t('Consenti contenuti espliciti')}<small>{t('Spento, i brani con la E sono in grigio e non si ascoltano. Vale per il tuo account: su tutti i dispositivi e nelle app Subsonic.')}</small></span>
		<span class="switch" class:on={explicit.on}></span>
	</button>

	<h2>{t('Qualità audio')}</h2>
	<button class="row" onclick={() => choose('wifi', t('Streaming con il Wi-Fi'))}><span>{t('Streaming con il Wi-Fi')}</span><span class="v">{LABELS[settings.wifi]}</span></button>
	<button class="row" onclick={() => choose('cell', t('Streaming con i dati mobili'))}><span>{t('Streaming con i dati mobili')}</span><span class="v">{LABELS[settings.cell]}</span></button>
	<button class="row" onclick={() => choose('download', t('Download'))}><span>{t('Download')}</span><span class="v">{LABELS[settings.download]}</span></button>
	{#if onWifi() === undefined}
		<p class="note">{t('Questo telefono non dice all’app se è in Wi-Fi: vale la qualità dei dati mobili.')}</p>
	{/if}
	<p class="note">{t('La qualità si applica al brano successivo.')}</p>
	{#if onWifi() !== undefined}
		<button class="row" onclick={() => ((settings.cellDownload = !settings.cellDownload), saveSettings(), downloads.resumeDownloads())} role="switch" aria-checked={settings.cellDownload}>
			<span>{t('Scarica con i dati mobili')}<small>{t('Spento, i download aspettano il Wi-Fi.')}</small></span>
			<span class="switch" class:on={settings.cellDownload}></span>
		</button>
	{/if}

	<h2>{t('Brani in anticipo')}</h2>
	<button class="row" onclick={() => chooseAhead('aheadWifi', t('Brani in anticipo con il Wi-Fi'))}><span>{t('Con il Wi-Fi')}</span><span class="v">{aheadLabel(settings.aheadWifi)}</span></button>
	<button class="row" onclick={() => chooseAhead('aheadCell', t('Brani in anticipo con i dati mobili'))}><span>{t('Con i dati mobili')}</span><span class="v">{aheadLabel(settings.aheadCell)}</span></button>
	<p class="note">{t('I brani successivi della coda si scaricano sul telefono mentre ascolti: si passa dall’uno all’altro senza attese. Ognuno consuma quanto il brano (circa 11 MB in alta qualità).')}{#if onWifi() === undefined}{' '}{t('Questo telefono non dice all’app se è in Wi-Fi: vale l’impostazione dei dati mobili.')}{/if}</p>

	<h2>Canvas</h2>
	<button class="row" onclick={() => ((settings.canvasWifi = !settings.canvasWifi), saveSettings())} role="switch" aria-checked={settings.canvasWifi}>
		<span>{t('Con il Wi-Fi')}</span>
		<span class="switch" class:on={settings.canvasWifi}></span>
	</button>
	<button class="row" onclick={() => ((settings.canvasCell = !settings.canvasCell), saveSettings())} role="switch" aria-checked={settings.canvasCell}>
		<span>{t('Con i dati mobili')}</span>
		<span class="switch" class:on={settings.canvasCell}></span>
	</button>
	<p class="note">{t('Brevi video in loop al posto della copertina, quando il brano ne ha uno. Consumano qualche MB a brano.')}{#if onWifi() === undefined}{' '}{t('Questo telefono non dice all’app se è in Wi-Fi: vale l’impostazione dei dati mobili.')}{/if}</p>

	<h2>{t('Spazio di archiviazione')}</h2>
	<div class="row"><span>{t('Brani scaricati')}</span><span class="v">{downloads.ids.size}</span></div>
	{#if space}
		<div class="row"><span>{t('Spazio occupato')}</span><span class="v">{mb(space.used)}</span></div>
		<div class="bar"><div style:width="{Math.min(100, (space.used / Math.max(1, space.quota)) * 100)}%"></div></div>
		<p class="note">{t('Disponibile per l’app: {0}', mb(space.quota))}</p>
	{/if}
	<button class="danger" disabled={!downloads.collections.length} onclick={clear}>{t('Rimuovi tutti i download')}</button>

	<h2>{t('Libreria')}</h2>
	<div class="row"><span>{t('Brani che ti piacciono')}</span><span class="v">{library.songs.length}</span></div>
	<div class="row"><span>{t('Album salvati')}</span><span class="v">{library.albums.length}</span></div>
	<div class="row"><span>{t('Artisti seguiti')}</span><span class="v">{library.artists.length}</span></div>
	<div class="row"><span>{t('Playlist')}</span><span class="v">{library.playlists.length}</span></div>
	<button class="row" onclick={() => openSheet(HiddenSongs, {})}><span>{t('Brani nascosti')}<small>{t('Tolti dai consigli dello Smart Shuffle')}</small></span><Icon name="right" size={18} /></button>
	<button class="row" onclick={() => library.refresh().then(() => toast(t('Libreria aggiornata')))}><span>{t('Ricarica la libreria')}</span></button>

	<h2>{t('Informazioni')}</h2>
	<div class="row"><span>yG Music</span><span class="v">{__VERSION__}</span></div>
	<a class="row link" href={APP} target="_blank" rel="noopener">
		<span>{t('Powered by Navify')}<small>{t('L’app per iPhone di Federico Buffagni da cui è nata questa')}</small></span><Icon name="external" size={18} />
	</a>
	<a class="logout" href="/auth/logout" onclick={signOut}>{t('Esci')}</a>
</div>

<style>
	.page { padding: calc(var(--safe-top) + 56px) 0 24px; }
	h1 { font-size: 24px; font-weight: 700; padding: 0 var(--pad) 8px; }
	h2 { font-size: 13px; font-weight: 700; color: var(--text-2); text-transform: uppercase; letter-spacing: 0.06em; padding: 24px var(--pad) 6px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; padding: 13px var(--pad); font-size: 16px; text-align: left; text-decoration: none; }
	.row .v { color: var(--text-2); font-size: 14px; text-align: right; }
	.row small { display: block; font-size: 12px; color: var(--text-2); margin-top: 2px; }
	.link :global(svg) { color: var(--text-2); }
	.note { font-size: 12px; color: var(--text-2); padding: 4px var(--pad) 0; }
	.bar { height: 4px; margin: 0 var(--pad); border-radius: 2px; background: var(--surface-highlight); overflow: hidden; }
	.bar div { height: 100%; background: var(--accent); }
	.switch { position: relative; flex: none; width: 44px; height: 26px; border-radius: 13px; background: var(--surface-highlight); transition: background 0.2s; }
	.switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: transform 0.2s var(--ease); }
	.switch.on { background: var(--accent); }
	.switch.on::after { transform: translateX(18px); }
	.name { width: 45%; min-width: 0; background: var(--field); border: 0; border-radius: 4px; padding: 8px 10px; color: var(--text); font: inherit; font-size: 14px; text-align: right; user-select: text; -webkit-user-select: text; }
	.danger { margin: 16px var(--pad) 0; font-size: 14px; font-weight: 700; color: #f15e6c; }
	.danger:disabled { opacity: 0.4; }
	.logout { display: block; width: fit-content; margin: 36px auto 0; font-size: 14px; font-weight: 700; padding: 12px 32px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.5); text-decoration: none; }
	.fade { gap: 12px; }
	.fade input { flex: 1; appearance: none; height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--accent, #1ed760) var(--p), rgb(255 255 255 / 0.3) var(--p)); }
	.fade input::-webkit-slider-thumb { appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; }
	.fade input::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: #fff; }
	.fade b { min-width: 34px; text-align: right; font-size: 14px; }
</style>
