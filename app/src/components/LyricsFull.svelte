<script lang="ts">
	import { nowLyrics } from '../lib/lyrics.svelte.ts'
	import { activeLine, fill, isSynced, pieces } from '../lib/lyrics.ts'
	import { player } from '../lib/player.svelte.ts'
	import { popOverlay } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import Scrubber from './Scrubber.svelte'
	import { togglePanel } from '../lib/layout.svelte.ts'

	/* Il testo a tutto schermo (LyricsView.swift): la riga cantata resta al
	 * centro; toccare una riga salta a quel punto del brano. Se si scorre a
	 * mano si smette di seguire finche' non si torna al centro. */
	/** embedded: nel pannello a destra del computer; i comandi stanno nella barra in basso */
	/** big: nella vista allargata del computer (ExpandedNow), righe grandi e senza intestazione */
	let { tint, embedded = false, big = false }: { tint: string; embedded?: boolean; big?: boolean } = $props()
	const close = () => (embedded ? togglePanel('lyrics') : popOverlay())
	const lines = $derived(nowLyrics.value?.line ?? [])
	const synced = $derived(isSynced(nowLyrics.value))
	const at = $derived(synced ? activeLine(lines, player.time) : -1)
	// word-timed lines (Deezer premium, lrcmux): each word lights up as it is sung
	const words = $derived(new Map((nowLyrics.value?.cueLine ?? []).filter((c) => lines[c.index]).map((c) => [c.index, pieces(lines[c.index]!, c.cue)])))
	// player.time moves about four times a second: between two updates the clock
	// runs on by itself, so the words fill smoothly
	let ms = $state(0)
	let clock = { t: 0, at: 0 }
	$effect(() => {
		clock = { t: player.time, at: performance.now() }
	})
	$effect(() => {
		if (!words.has(at)) return
		if (!player.playing) return void (ms = player.time * 1000)
		let frame = 0
		const tick = () => {
			ms = (clock.t + Math.min(0.5, (performance.now() - clock.at) / 1000)) * 1000
			frame = requestAnimationFrame(tick)
		}
		tick()
		return () => cancelAnimationFrame(frame)
	})
	let box = $state<HTMLElement>()
	// si smette di seguire solo quando e' il dito a scorrere
	let follow = $state(true)

	$effect(() => {
		if (!box || !follow || at < 0) return
		const el = box.querySelectorAll('.line')[at] as HTMLElement | undefined
		if (!el) return
		box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: 'smooth' })
	})
</script>

<div class="full" class:embedded class:big style:background={tint}>
	{#if !big}
	<div class="bar">
		<button class="icon" onclick={close} aria-label={t('Chiudi')}><Icon name={embedded ? 'close' : 'down'} size={embedded ? 18 : 22} weight={2.4} /></button>
		<div class="what">
			<p class="title ellipsis">{player.current?.title}</p>
			<p class="artist ellipsis">{player.current?.artist}</p>
		</div>
		{#if !embedded}<span class="icon"></span>{/if}
	</div>
	{/if}
	<div class="lines" role="presentation" bind:this={box} ontouchmove={() => (follow = false)} onwheel={() => (follow = false)}>
		{#each lines as line, i}
			<button class="line" class:sung={synced && i <= at} class:now={i === at} disabled={!synced} onclick={() => line.start !== undefined && (player.seek(line.start / 1000), (follow = true))}>
				{#if words.has(i)}{#each words.get(i)! as p}{#if p.start === undefined}{p.text}{:else}<span class="w" style:--p={i === at ? fill(p, ms) : undefined}>{p.text}</span>{/if}{/each}{:else}{line.value || '♪'}{/if}
			</button>
		{/each}
		{#if !synced && lines.length}<p class="plain">{t('Questo testo non è sincronizzato col brano.')}</p>{/if}
	</div>
	{#if !follow && synced}
		<button class="resume press-soft" onclick={() => (follow = true)}>{t('Torna al punto del brano')}</button>
	{/if}
	{#if !embedded}
	<div class="controls">
		<Scrubber time={player.time} duration={player.duration} onseek={(s) => player.seek(s)} />
		<div class="buttons">
			<button class="play press" onclick={() => player.toggle()} aria-label={player.playing ? t('Metti in pausa') : t('Riproduci')}>
				<Icon name={player.playing ? 'pause' : 'play'} size={26} />
			</button>
		</div>
	</div>
	{/if}
</div>

<style>
	.full { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; padding: var(--safe-top) 0 var(--safe-bottom); animation: up 0.35s var(--ease); }
	@keyframes up { from { transform: translateY(100%); } }
	.embedded { position: relative; inset: auto; z-index: auto; height: 100%; padding: 0; animation: none; border-radius: 8px; overflow: hidden; }
	.embedded .line { font-size: 22px; }
	.embedded .lines { padding-bottom: 30%; }
	.embedded .resume { bottom: 20px; }
	.big { border-radius: 0; background: transparent !important; }
	.big .line { font-size: clamp(28px, 3.6vw, 52px); font-weight: 800; letter-spacing: -0.02em; line-height: 1.2; padding: 10px 0; }
	.big .lines { padding: 40px 14% 40vh; }
	.bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; }
	.icon { width: 40px; height: 40px; display: grid; place-items: center; flex: none; }
	.what { flex: 1; min-width: 0; text-align: center; }
	.title { font-size: 15px; font-weight: 700; }
	.artist { font-size: 14px; color: rgb(0 0 0 / 0.6); }
	.lines { flex: 1; overflow-y: auto; padding: 20px 22px 40vh; mask-image: linear-gradient(transparent, #000 8%, #000 85%, transparent); }
	.line { display: block; width: 100%; text-align: left; font-size: 25px; font-weight: 700; line-height: 1.3; padding: 6px 0; color: rgb(0 0 0 / 0.38); transition: color 0.3s; }
	.line.sung { color: rgb(0 0 0 / 0.88); }
	.line.now { color: #fff; }
	/* Apple Music style: the line being sung is dim, and each word fills with white
	 * from the left as it is sung, with a soft edge, rising slightly */
	.line.now .w { color: transparent; background: linear-gradient(90deg, #fff calc(var(--p, 0) * (100% + 0.6em) - 0.6em), rgb(255 255 255 / 0.4) calc(var(--p, 0) * (100% + 0.6em))); -webkit-background-clip: text; background-clip: text; position: relative; top: calc(var(--p, 0) * -2px); }
	.line:disabled { color: rgb(0 0 0 / 0.88); cursor: default; }
	.plain { font-size: 13px; color: rgb(0 0 0 / 0.55); margin-top: 24px; }
	.resume { position: absolute; left: 50%; bottom: calc(var(--safe-bottom) + 120px); transform: translateX(-50%); background: #000; color: #fff; font-size: 13px; font-weight: 700; padding: 10px 16px; border-radius: 999px; }
	.controls { padding: 8px 24px 16px; }
	.buttons { display: flex; justify-content: center; margin-top: 8px; }
	.play { width: 56px; height: 56px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; }
</style>
