<script lang="ts">
	import { jam, showJam } from '../lib/jam.svelte.ts'
	import { saveSong } from '../lib/save.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { layout, togglePanel } from '../lib/layout.svelte.ts'
	import { open, screens } from '../lib/screens.svelte.ts'
	import { go, popOverlay } from '../lib/router.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import { mount, unmount } from 'svelte'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Scrubber from './Scrubber.svelte'
	import MiniWindow from './MiniWindow.svelte'
	import { connect } from '../lib/connect.svelte.ts'
	import { openSongMenu } from '../lib/menus.ts'

	/* La barra dei comandi in basso, sul computer, come Spotify desktop: a
	 * sinistra il brano (la copertina apre e chiude il pannello "in
	 * riproduzione"), al centro i comandi e il tempo, a destra testo, coda,
	 * AirPlay, volume, mini player e schermo intero. Sempre li', anche senza
	 * brano. */
	const song = $derived(player.current)
	const liked = $derived(song ? library.has(song) : false)
	const vol = $derived(player.muted ? 0 : player.volume)
	const showDevices = () => layout.panel !== 'devices' && togglePanel('devices')
	let volBar: HTMLElement
	const volAt = (e: PointerEvent) => {
		const r = volBar.getBoundingClientRect()
		player.setVolume((e.clientX - r.left) / r.width)
	}

	/* Il mini player in una finestra sempre in primo piano: gli stili della
	 * pagina si copiano nella finestra nuova, il componente resta di qui. */
	type PipWindow = Window & typeof globalThis
	const pip = (window as unknown as { documentPictureInPicture?: { requestWindow: (o: object) => Promise<PipWindow>; window: PipWindow | null } }).documentPictureInPicture
	async function miniplayer() {
		if (!pip) return
		if (pip.window) return pip.window.close()
		const w = await pip.requestWindow({ width: 320, height: 320 })
		for (const sheet of document.styleSheets) {
			try {
				const style = w.document.createElement('style')
				style.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n')
				w.document.head.append(style)
			} catch {}
		}
		w.document.title = 'yG Music'
		const app = mount(MiniWindow, { target: w.document.body })
		w.addEventListener('pagehide', () => unmount(app))
	}

	/* Schermo intero come Spotify: il player grande e il browser a tutto
	 * schermo. Chiudendo l'uno si esce anche dall'altro, e viceversa (Esc). */
	let full = false
	function fullscreen() {
		open('player')
		full = true
		document.documentElement.requestFullscreen?.().catch(() => {})
	}
	$effect(() => {
		if (screens.player || !full) return
		full = false
		if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
	})
</script>

<svelte:document onfullscreenchange={() => !document.fullscreenElement && full && screens.player && popOverlay()} />

<footer class="bar">
	<div class="now" role="presentation" oncontextmenu={(e) => song && (e.preventDefault(), openSongMenu(e, song))}>
		{#if song}
			<button class="art" onclick={() => togglePanel('now')} title={layout.panel === 'now' ? t('Nascondi la vista In riproduzione') : t('Mostra la vista In riproduzione')}><Cover id={song.coverArt} size={120} /></button>
			<div class="what">
				<button class="title ellipsis" onclick={() => song.albumId && go({ name: 'album', id: song.albumId })}>{song.title}</button>
				<button class="artist ellipsis" onclick={() => song.artistId && go({ name: 'artist', id: song.artistId })}>{song.artist}</button>
			</div>
			<button class="icon" class:on={liked} onclick={() => saveSong(song)} title={liked ? t('Aggiungi alla playlist') : t('Aggiungi ai brani che ti piacciono')}>
				<Icon name={liked ? 'saved-circle' : 'add-circle'} size={20} weight={1.7} />
			</button>
		{/if}
	</div>

	<div class="center">
		<div class="buttons">
			<button class="icon" class:on={player.q.shuffle} onclick={() => player.toggleShuffle()} title={t('Riproduzione casuale')}><Icon name={player.smart ? 'shuffle-smart' : 'shuffle'} size={17} />{#if player.q.shuffle}<i class="dot"></i>{/if}</button>
			<button class="icon strong" onclick={() => player.previous()} disabled={!song} title={t('Precedente')}><Icon name="previous" size={17} /></button>
			<button class="play" onclick={() => player.toggle()} disabled={!song} title={player.playing ? t('Metti in pausa') : t('Riproduci')}>
				<Icon name={player.playing ? 'pause' : 'play'} size={16} />
			</button>
			<button class="icon strong" onclick={() => player.next()} disabled={!song} title={t('Successivo')}><Icon name="next" size={17} /></button>
			<button class="icon" class:on={player.repeat !== 'off'} onclick={() => player.cycleRepeat()} title={player.repeat === 'one' ? t('Ripeti brano') : player.repeat === 'all' ? t('Ripeti tutto') : t('Ripeti')}>
				<Icon name="repeat" size={17} />{#if player.repeat === 'one'}<b class="one">1</b>{/if}{#if player.repeat !== 'off'}<i class="dot"></i>{/if}
			</button>
		</div>
		<Scrubber inline loading={player.buffering} time={player.time} duration={song ? player.duration : 0} onseek={(s) => player.seek(s)} />
	</div>

	<div class="right">
		<button class="icon" class:on={layout.panel === 'lyrics'} disabled={!song} onclick={() => togglePanel('lyrics')} title={t('Testo')}><Icon name="lyrics-bar" size={18} weight={1.6} />{#if layout.panel === 'lyrics'}<i class="dot"></i>{/if}</button>
		<button class="icon" class:on={layout.panel === 'queue'} onclick={() => togglePanel('queue')} title={t('Coda')}><Icon name="queue-bar" size={18} weight={1.6} />{#if layout.panel === 'queue'}<i class="dot"></i>{/if}</button>
		<!-- like Spotify on the computer: Connect opens in the panel on the right -->
		<button class="icon" class:on={layout.panel === 'devices' || !!player.remote || !!jam.id} onclick={() => togglePanel('devices')} title={t('Connetti a un dispositivo')}><Icon name="connect" size={18} weight={1.6} />{#if layout.panel === 'devices'}<i class="dot"></i>{/if}</button>
		<button class="icon" onclick={() => player.toggleMute()} title={vol ? t('Silenzia') : t('Riattiva audio')}><Icon name={!vol ? 'speaker-mute' : vol < 0.5 ? 'speaker-low' : 'speaker'} size={18} weight={1.6} /></button>
		<div
			class="vol"
			bind:this={volBar}
			role="slider"
			tabindex="0"
			aria-label={t('Volume')}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(vol * 100)}
			onpointerdown={(e) => ((e.currentTarget as HTMLElement).setPointerCapture(e.pointerId), volAt(e))}
			onpointermove={(e) => e.buttons && volAt(e)}
			onkeydown={(e) => (e.key === 'ArrowRight' ? player.setVolume(vol + 0.05) : e.key === 'ArrowLeft' ? player.setVolume(vol - 0.05) : null)}
			onwheel={(e) => player.setVolume(vol - Math.sign(e.deltaY) * 0.05)}
		>
			<div class="vtrack"><div class="vfill" style:width="{vol * 100}%"></div><div class="vknob" style:left="{vol * 100}%"></div></div>
		</div>
		{#if pip}<button class="icon" disabled={!song} onclick={miniplayer} title={t('Apri il mini player')}><Icon name="miniplayer" size={18} weight={1.6} /></button>{/if}
		<button class="icon" disabled={!song} onclick={fullscreen} title={t('Schermo intero')}><Icon name="fullscreen" size={18} weight={1.6} /></button>
	</div>
</footer>
<!-- come Spotify desktop: la striscia verde quando la musica suona su un altro dispositivo -->
{#if jam.view}
	<button class="elsewhere" onclick={showJam}><Icon name="jam" size={14} />{jam.mode === 'host' ? t('Stai ospitando una Jam') : t('Jam di {0}', jam.view.host.name)} · {tn(jam.view.people.length, '1 persona', '{0} persone')}</button>
{:else if player.remote}
	<button class="elsewhere" onclick={showDevices}><Icon name="volume" size={14} />{t('In riproduzione su {0}', player.remote.name)}</button>
{/if}

<style>
	.elsewhere { display: flex; align-items: center; justify-content: flex-end; gap: 8px; width: 100%; height: 24px; padding: 0 24px; background: var(--accent-bright); color: #000; font-size: 13px; font-weight: 700; }
	.bar { display: grid; grid-template-columns: minmax(180px, 30%) minmax(300px, 40%) minmax(180px, 30%); align-items: center; height: 72px; padding: 0 8px; background: #000; }
	.now { display: flex; align-items: center; gap: 12px; min-width: 0; }
	.art { width: 56px; flex: none; border-radius: 4px; overflow: hidden; margin-left: 8px; }
	.what { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
	.title { font-size: 14px; max-width: 100%; text-align: left; }
	.artist { font-size: 12px; color: var(--text-2); max-width: 100%; text-align: left; }
	.title:hover, .artist:hover { text-decoration: underline; color: var(--text); }
	.center { display: flex; flex-direction: column; align-items: stretch; gap: 6px; max-width: 720px; width: 100%; justify-self: center; }
	.buttons { display: flex; justify-content: center; align-items: center; gap: 16px; }
	.icon { position: relative; width: 32px; height: 32px; display: grid; place-items: center; color: var(--text-2); }
	.icon:hover:not(:disabled) { color: var(--text); }
	.icon.strong { color: var(--text); }
	.icon.on { color: var(--accent); }
	.icon:disabled, .play:disabled { opacity: 0.4; cursor: default; }
	.dot { position: absolute; bottom: 0; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--accent); }
	.one { position: absolute; top: 3px; right: 3px; font-size: 7px; font-weight: 800; background: #000; border-radius: 50%; width: 10px; height: 10px; display: grid; place-items: center; }
	.play { width: 32px; height: 32px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; }
	.play:hover:not(:disabled) { transform: scale(1.06); }
	.right { display: flex; align-items: center; justify-content: flex-end; gap: 4px; padding-right: 8px; }
	/* il volume come la barra del tempo: al passaggio verde, col pallino */
	.vol { width: 93px; height: 24px; display: flex; align-items: center; cursor: pointer; margin-right: 4px; }
	.vtrack { position: relative; width: 100%; height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.3); }
	.vfill { height: 100%; border-radius: 2px; background: #fff; }
	.vknob { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #fff; box-shadow: 0 2px 4px rgb(0 0 0 / 0.5); opacity: 0; }
	.vol:hover .vfill, .vol:focus-visible .vfill { background: var(--accent); }
	.vol:hover .vknob, .vol:focus-visible .vknob { opacity: 1; }
</style>
