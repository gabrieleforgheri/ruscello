<script lang="ts">
	import { saveSong } from '../lib/save.ts'
	import { keepSuggestion, rejectSuggestion } from '../lib/smart.ts'
	import { player, contextLabel, contextRoute } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { screens, open } from '../lib/screens.svelte.ts'
	import { popOverlay, go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { css, darkened, tintOf } from '../lib/color.ts'
	import { drag } from '../lib/gestures.ts'
	import { artistInfo, getArtist, type Artist } from '../lib/subsonic.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Scrubber from './Scrubber.svelte'
	import LyricsCard from './LyricsCard.svelte'
	import SongActions from './SongActions.svelte'
	import SleepTimer from './SleepTimer.svelte'
	import DeviceSheet from './DeviceSheet.svelte'
	import { connect } from '../lib/connect.svelte.ts'
	import { settings, onWifi } from '../lib/settings.svelte.ts'

	/* Il player a tutto schermo (NowPlayingView.swift). Si chiude
	 * trascinandolo giu' dalla parte alta; la copertina si scorre di lato per
	 * cambiare brano. Sotto, scorrendo: il testo e l'artista. Su un tablet in
	 * orizzontale copertina e comandi stanno a sinistra, il testo a destra. */
	const song = $derived(player.current!)
	let tint = $state({ h: 0, s: 0, v: 0.3 })
	$effect(() => {
		const id = song?.coverArt
		tintOf(id).then((c) => c && id === player.current?.coverArt && (tint = c))
	})
	const bg = $derived(css(tint))
	const deep = $derived(css(darkened(tint)))

	let artist = $state<Artist & { photo?: string }>()
	$effect(() => {
		const id = song?.artistId
		if (!id) return void (artist = undefined)
		getArtist(id).then(async (a) => {
			const info = await artistInfo(id).catch(() => undefined)
			if (player.current?.artistId === id) artist = { ...a, photo: info?.largeImageUrl ?? a.artistImageUrl }
		}).catch(() => {})
	})

	// il Canvas di Spotify (src/spotify.ts): un video in loop al posto della
	// copertina, quando il brano ce l'ha. Qualche MB: non coi dati mobili
	// dichiarati, col risparmio dati o con meno animazioni
	let canvas = $state<string>()
	let canvasOn = $state(false)
	let video = $state<HTMLVideoElement>()
	$effect(() => {
		const id = song?.id
		canvas = undefined
		canvasOn = false
		const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
		if (!id || !settings.canvas || !navigator.onLine || onWifi() === false || saveData || matchMedia('(prefers-reduced-motion: reduce)').matches) return
		fetch(`/app/api/brano/${encodeURIComponent(id)}/canvas`, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : {}))
			.then((d: { url?: string }) => player.current?.id === id && (canvas = d.url))
			.catch(() => {})
	})
	// in pausa si ferma anche il video, come in Spotify
	$effect(() => {
		if (!video) return
		if (player.playing) video.play().catch(() => {})
		else video.pause()
	})

	// trascinare giu' chiude; di lato sulla copertina cambia brano
	let dy = $state(0)
	let dx = $state(0)
	let width = $state(390)
	const liked = $derived(song ? library.has(song) : false)
	const prev = $derived(player.q.list[player.q.index - 1]?.song)
	const next = $derived(player.upcoming[0]?.song)
	let scrolled = $state(0)
	let playerHeight = $state(700)

	// dalla copertina (o dal Canvas, che e' mezzo schermo) in su si scorre la
	// pagina; in giu', da in cima, il browser non deve prendersi il tocco: resta
	// al trascinamento che chiude il player. Listener non passivo, a mano:
	// quelli di Svelte su touchmove sono passivi
	let scroller = $state<HTMLElement>()
	$effect(() => {
		const el = scroller
		if (!el) return
		let y0 = 0
		const start = (e: TouchEvent) => (y0 = e.touches[0]!.clientY)
		const move = (e: TouchEvent) => {
			if (e.cancelable && el.scrollTop <= 0 && e.touches[0]!.clientY > y0 && (e.target as Element).closest('.art-wrap')) e.preventDefault()
		}
		el.addEventListener('touchstart', start, { passive: true })
		el.addEventListener('touchmove', move, { passive: false })
		return () => {
			el.removeEventListener('touchstart', start)
			el.removeEventListener('touchmove', move)
		}
	})

</script>

{#if song}
	<div class="np" style:--tint={bg} style:--deep={deep} style:transform={dy ? `translateY(${dy}px)` : undefined} class:dragging={dy > 0} class:canvas={canvasOn}>
		<div class="scroll" bind:this={scroller} onscroll={(e) => (scrolled = e.currentTarget.scrollTop)}>
			<div
				class="player"
				bind:clientHeight={playerHeight}
				bind:clientWidth={width}
				use:drag={{
					axis: 'y',
					canStart: (d, _x, _y, target) => d > 0 && !!target.closest('.grab'),
					move: (d) => (dy = Math.max(0, d)),
					end: (d, v) => {
						if (d > 140 || v > 0.7) popOverlay()
						dy = 0
					}
				}}
			>
				<!-- il Canvas occupa solo il player e scorre con lui, non e' uno sfondo -->
				{#if canvas}
					<div class="canvas-bg" aria-hidden="true">
						<video src={canvas} bind:this={video} muted loop playsinline onloadeddata={() => (canvasOn = true)}></video>
					</div>
				{/if}
				<div class="bar grab">
					<button class="icon" onclick={popOverlay} aria-label={t('Chiudi')}><Icon name="down" size={22} weight={2.4} /></button>
					<button class="from" onclick={() => { const r = contextRoute(player.context); if (r) go(r) }}>
						<!-- come Spotify: solo il nome della sorgente; il tipo resta per i lettori di schermo -->
						<span class="ctx ellipsis" aria-label="{contextLabel(player.context)}: {player.context?.title ?? ''}">{player.context?.title || contextLabel(player.context)}</span>
					</button>
					<button class="icon" onclick={() => openSheet(SongActions, { song })} aria-label={t('Altre opzioni')}><Icon name="more" size={20} /></button>
				</div>

				<div
					class="art-wrap grab"
					use:drag={{
						axis: 'x',
						canStart: (d) => (d < 0 && !!next) || (d > 0 && (!!prev || player.time > 3)),
						move: (d) => (dx = d),
						end: (d, v) => {
							if (d < -width * 0.25 || v < -0.5) player.next()
							else if (d > width * 0.25 || v > 0.5) player.previous()
							dx = 0
						}
					}}
				>
					<div class="art-row" class:dragging={dx !== 0} class:peek={dx !== 0} style:transform="translateX({dx}px)">
						<div class="art side">{#if prev}<Cover id={prev.coverArt} size={600} radius="6px" />{/if}</div>
						<div class="art"><Cover id={song.coverArt} size={600} radius="6px" eager /></div>
						<div class="art side">{#if next}<Cover id={next.coverArt} size={600} radius="6px" />{/if}</div>
					</div>
				</div>

				<div class="controls">
					<div class="title-row">
						{#if canvasOn}<div class="thumb"><Cover id={song.coverArt} size={120} radius="4px" /></div>{/if}
						<div class="what">
							<button class="title ellipsis" onclick={() => song.albumId && go({ name: 'album', id: song.albumId })}>{song.title}</button>
							<button class="artist ellipsis" onclick={() => song.artistId && go({ name: 'artist', id: song.artistId })}>{#if player.suggested}<span class="smart-badge" title={t('Consigliato')}><Icon name="sparkle" size={10} /></span>{/if}{song.artist}</button>
						</div>
						{#if player.suggested}
							<!-- un consiglio dello Smart Shuffle, come Spotify: toglierlo o tenerlo -->
							<button class="save press" onclick={rejectSuggestion} aria-label={t('Togli dai consigli')}><Icon name="close" size={24} weight={2} /></button>
							<button class="save press" onclick={keepSuggestion} aria-label={t('Aggiungi a {0}', player.context?.title ?? '')}><Icon name="add-circle" size={26} weight={1.6} /></button>
						{:else}
						<button class="save press" class:on={liked} onclick={() => saveSong(song)} aria-label={liked ? t('Aggiungi alla playlist') : t('Aggiungi ai brani che ti piacciono')}>
							<Icon name={liked ? 'saved-circle' : 'add-circle'} size={26} weight={1.6} />
						</button>
						{/if}
					</div>
					<Scrubber time={player.time} duration={player.duration} onseek={(s) => player.seek(s)} />
					<div class="transport">
						<button class="t press" class:on={player.q.shuffle} onclick={() => player.toggleShuffle()} aria-label={t('Riproduzione casuale')}>
							<Icon name={player.smart ? 'shuffle-smart' : 'shuffle'} size={22} />{#if player.q.shuffle}<i class="dot"></i>{/if}
						</button>
						<button class="t big press" onclick={() => player.previous()} aria-label={t('Precedente')}><Icon name="previous" size={30} /></button>
						<button class="playbtn" onclick={() => player.toggle()} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}>
							{#if player.buffering}<span class="spinner dark"></span>{:else}<Icon name={player.playing ? 'pause' : 'play'} size={28} />{/if}
						</button>
						<button class="t big press" onclick={() => player.next()} aria-label={t('Successivo')}><Icon name="next" size={30} /></button>
						<button class="t press" class:on={player.repeat !== 'off'} onclick={() => player.cycleRepeat()} aria-label={player.repeat === 'one' ? t('Ripeti brano') : player.repeat === 'all' ? t('Ripeti tutto') : t('Ripeti')}>
							<Icon name="repeat" size={22} />{#if player.repeat === 'one'}<b class="one">1</b>{/if}{#if player.repeat !== 'off'}<i class="dot"></i>{/if}
						</button>
					</div>
					<div class="bottom">
						<!-- il dispositivo, come Spotify: verde col nome se suona altrove -->
						{#if player.remote}
							<button class="device press" onclick={() => openSheet(DeviceSheet, {})}><Icon name={player.remote.kind === 'phone' ? 'phone' : player.remote.kind === 'tablet' ? 'tablet' : 'laptop'} size={20} weight={1.7} /><span class="ellipsis">{player.remote.name}</span></button>
						{:else if connect.enabled || player.airplay}
							<button class="t press" onclick={() => openSheet(DeviceSheet, {})} aria-label={t('Connetti a un dispositivo')}><Icon name="devices" size={22} weight={1.7} /></button>
						{:else}<span></span>{/if}
						<div class="right">
							<button class="t press" class:on={!!player.sleep} onclick={() => openSheet(SleepTimer, {})} aria-label={t('Timer di spegnimento')}>
								<Icon name="timer" size={20} />{#if player.sleep}<i class="dot"></i>{/if}
							</button>
							<button class="t press" onclick={() => open('queue')} aria-label={t('Coda')}><Icon name="queue" size={20} /></button>
						</div>
					</div>
				</div>
			</div>

			<div class="below">
				<LyricsCard tint={bg} onopen={() => open('lyrics')} />
				{#if artist}
					<button class="about" onclick={() => go({ name: 'artist', id: artist!.id })}>
						<div class="photo" style:background-image={artist.photo ? `url("${artist.photo}")` : undefined}>
							<span>{t("Informazioni sull'artista")}</span>
						</div>
						<div class="about-text">
							<p class="name">{artist.name}</p>
							<p class="sub">{artist.albumCount ? t('{0} uscite', artist.albumCount) : t('Artista')}</p>
						</div>
					</button>
				{/if}
			</div>
		</div>

		<!-- la barra compatta in cima quando si scorre oltre il player -->
		<div class="mini-top" class:show={scrolled > playerHeight - 80}>
			<button class="icon" onclick={popOverlay} aria-label={t('Chiudi')}><Icon name="down" size={20} weight={2.4} /></button>
			<div class="what"><p class="ellipsis"><b>{song.title}</b></p><p class="ellipsis sub">{song.artist}</p></div>
			<button class="icon" onclick={() => player.toggle()} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}><Icon name={player.playing ? 'pause' : 'play'} size={22} /></button>
		</div>
	</div>
{/if}

<style>
	.np { position: fixed; inset: 0; z-index: 50; background: linear-gradient(var(--tint), var(--deep) 75%, #121212); animation: up 0.42s cubic-bezier(0.2, 0.9, 0.25, 1); transition: transform 0.3s var(--ease), background 0.5s; }
	.np.dragging { transition: none; }
	@keyframes up { from { transform: translateY(100%); } }
	.scroll { position: absolute; inset: 0; overflow-y: auto; overscroll-behavior: contain; }
	/* un po' meno alto dello schermo: sotto si affaccia la scheda del testo,
	   come in Spotify, e si capisce che si scorre */
	.player { position: relative; isolation: isolate; display: flex; flex-direction: column; min-height: calc(100dvh - 64px); padding: var(--safe-top) 24px 20px; }
	/* col Canvas sotto il player il fondo e' scuro, come Spotify: il video sfuma li' */
	.np.canvas { background: #121212; }
	.grab { touch-action: none; }
	/* in su scorre (il browser), di lato cambia brano, in giu' chiude (sopra) */
	.art-wrap { touch-action: pan-y; }
	.bar { display: flex; align-items: center; gap: 4px; margin: 4px -12px 0; height: 52px; }
	.icon { width: 40px; height: 40px; display: grid; place-items: center; flex: none; }
	.from { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; }
	.ctx { font-size: 15px; font-weight: 700; max-width: 100%; }
	.art-wrap { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; margin: 0 -24px; padding: 3vh 0; min-height: 0; }
	.art-row { display: flex; gap: 48px; transition: transform 0.35s var(--ease); }
	.art-row.dragging { transition: none; }
	.art { width: min(calc(100vw - 48px), 52vh, 560px); flex: none; box-shadow: 0 12px 44px rgb(0 0 0 / 0.45); border-radius: 6px; }
	.art.side { box-shadow: none; opacity: 0.6; visibility: hidden; }
	/* col Canvas la copertina grande lascia il posto al video */
	.np.canvas .art { visibility: hidden; }
	/* le copertine accanto si vedono solo mentre si trascina */
	.peek .art.side { visibility: visible; }
	.controls { flex: none; }
	.canvas-bg { position: absolute; inset: 0; z-index: -1; overflow: hidden; opacity: 0; transition: opacity 0.6s; pointer-events: none; }
	.np.canvas .canvas-bg { opacity: 1; }
	.canvas-bg video { width: 100%; height: 100%; object-fit: cover; }
	/* scuro in alto e soprattutto in basso: titolo e comandi restano leggibili */
	.canvas-bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(0 0 0 / 0.35), transparent 18%, transparent 40%, rgb(0 0 0 / 0.7) 80%, #121212); }
	.thumb { width: 48px; flex: none; }
	.title-row { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
	.what { flex: 1; min-width: 0; }
	.title { display: block; max-width: 100%; font-size: 22px; font-weight: 700; text-align: left; }
	.artist { display: block; max-width: 100%; font-size: 15px; color: rgb(255 255 255 / 0.72); text-align: left; margin-top: 2px; }
	.save { color: #fff; }
	.save.on { color: var(--accent); }
	.transport { display: flex; align-items: center; justify-content: space-between; margin: 6px -6px 0; }
	.t { position: relative; width: 44px; height: 44px; display: grid; place-items: center; color: #fff; }
	.t.big { width: 50px; height: 50px; }
	.t.on { color: var(--accent); }
	.dot { position: absolute; bottom: 2px; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--accent); }
	.one { position: absolute; top: 9px; right: 7px; font-size: 8px; font-weight: 800; background: var(--deep); border-radius: 50%; width: 11px; height: 11px; display: grid; place-items: center; }
	.playbtn { width: 64px; height: 64px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; }
	.bottom { display: flex; justify-content: space-between; align-items: center; margin: 8px -10px 0; }
	.right { display: flex; gap: 8px; }
	.device { display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 60%; height: 44px; padding: 0 10px; color: var(--accent-bright); font-size: 14px; font-weight: 600; }
	.below { padding: 8px 12px calc(var(--safe-bottom) + 24px); display: flex; flex-direction: column; gap: 16px; }
	.about { display: block; width: 100%; text-align: left; border-radius: 12px; overflow: hidden; background: var(--surface-highlight); }
	.photo { height: 220px; background: var(--deep) center / cover; display: flex; align-items: flex-start; padding: 14px; }
	.photo span { font-size: 17px; font-weight: 700; text-shadow: 0 1px 4px rgb(0 0 0 / 0.5); }
	.about-text { padding: 14px; }
	.name { font-size: 19px; font-weight: 700; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 4px; }
	.mini-top { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 8px; padding: calc(var(--safe-top) + 6px) 12px 6px; background: var(--deep); transform: translateY(-100%); transition: transform 0.25s var(--ease); }
	.mini-top.show { transform: none; }
	.mini-top .what { font-size: 15px; }
	.mini-top .sub { font-size: 13px; color: rgb(255 255 255 / 0.7); }
	/* tablet in orizzontale: due colonne, player a sinistra e sotto-contenuti a destra */
	@media (min-width: 900px) and (orientation: landscape) {
		.scroll { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: hidden; }
		.player { min-height: 0; height: 100dvh; padding-left: 48px; padding-right: 48px; }
		.art { width: min(calc(50vw - 96px), 52vh, 520px); }
		.below { overflow-y: auto; height: 100dvh; padding: calc(var(--safe-top) + 72px) 32px 32px; }
		.mini-top { display: none; }
	}
</style>
