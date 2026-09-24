<script lang="ts">
	import { nav, back, SLIDE_MS, type Tab } from '../lib/router.svelte.ts'
	import { drag } from '../lib/gestures.ts'
	import Page from './Page.svelte'

	/* La pila di pagine di una scheda: la nuova entra da destra sopra la
	 * precedente, che scivola un po' a sinistra e si scurisce, come su iOS.
	 * Dal bordo sinistro si torna indietro col dito. Le pagine sotto restano
	 * montate (nascoste): tornando indietro si ritrovano dove erano. */
	let { tab, visible }: { tab: Tab; visible: boolean } = $props()

	let width = $state(390)
	let el: HTMLElement
	const pages = $derived(nav.stacks[tab])
	const liveCount = $derived(pages.filter((p) => p.state !== 'leave').length)
	let dragging = $state(false)

	const idle = $derived(pages.flatMap((p, i) => (p.state === 'idle' ? [i] : [])))
	const topIdle = $derived(idle.at(-1) ?? -1)
	const underIdle = $derived(idle.at(-2) ?? -1)

	function style(i: number): string {
		const d = tab === nav.tab ? nav.drag : 0
		if (pages[i]!.state !== 'idle') return 'transform: translateX(100%); z-index: 3'
		if (i === topIdle) return `transform: translateX(${d}px); z-index: 2`
		// quella subito sotto si vede mentre l'altra entra, esce o si trascina
		if (i === underIdle) return `transform: translateX(calc(-30% + ${d * 0.3}px)); z-index: 1; --dim: ${(0.35 * (1 - d / width)).toFixed(3)}`
		return 'transform: translateX(-30%); visibility: hidden'
	}
</script>

<div
	class="stack"
	class:hidden={!visible}
	class:dragging
	bind:clientWidth={width}
	bind:this={el}
	use:drag={{
		axis: 'x',
		// dal bordo sinistro, verso destra, e solo se c'e' una pagina a cui tornare
		canStart: (d, x) => d > 0 && x - el.getBoundingClientRect().left < 28 && liveCount > 1,
		move: (d) => {
			dragging = true
			nav.drag = Math.max(0, d)
		},
		end: (d, v) => {
			dragging = false
			if (d > width * 0.35 || v > 0.5) back()
			else nav.drag = 0
		}
	}}
>
	{#each pages as p, i (p.key)}
		<div class="slot" style={style(i)} style:--ms="{SLIDE_MS}ms" inert={i !== topIdle}>
			<Page route={p.route} active={visible && i === topIdle} />
		</div>
	{/each}
</div>

<style>
	.stack { position: absolute; inset: 0; overflow: hidden; touch-action: pan-y; }
	.hidden { visibility: hidden; pointer-events: none; }
	.slot {
		position: absolute;
		inset: 0;
		background: var(--base);
		transition: transform var(--ms) cubic-bezier(0.25, 0.8, 0.25, 1), visibility 0s;
		will-change: transform;
	}
	/* la pagina sotto si scurisce mentre quella sopra la copre */
	.slot::after { content: ''; position: absolute; inset: 0; background: #000; opacity: var(--dim, 0); pointer-events: none; transition: opacity var(--ms); }
	.dragging .slot, .dragging .slot::after { transition: none; }
</style>
