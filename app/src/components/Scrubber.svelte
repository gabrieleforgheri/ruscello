<script lang="ts">
	import { clock } from '../lib/format.ts'
	/* La barra del tempo del player: si trascina, e mentre la si tiene il
	 * tempo mostrato segue il dito invece del brano. */
	/** inline: i tempi ai lati della barra, come nella barra dei comandi del computer */
	/** loading: the song is loading, the pulse from the centre (.loading-pulse in app.css) */
	let { time, duration, onseek, inline = false, loading = false }: { time: number; duration: number; onseek: (s: number) => void; inline?: boolean; loading?: boolean } = $props()
	let dragging = $state<number>()
	let bar: HTMLElement
	const shown = $derived(dragging ?? time)
	const ratio = $derived(duration ? Math.min(1, Math.max(0, shown / duration)) : 0)

	const at = (e: PointerEvent) => {
		const r = bar.getBoundingClientRect()
		return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration
	}
</script>

<div class="wrap" class:inline>
{#if inline}<span class="t">{clock(shown)}</span>{/if}
<div
	class="scrub"
	class:dragging={dragging !== undefined}
	role="slider"
	tabindex="0"
	aria-valuemin={0}
	aria-valuemax={Math.round(duration)}
	aria-valuenow={Math.round(shown)}
	aria-valuetext={clock(shown)}
	onpointerdown={(e) => {
		if (!duration) return
		;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
		dragging = at(e)
	}}
	onpointermove={(e) => dragging !== undefined && (dragging = at(e))}
	onpointerup={() => {
		if (dragging !== undefined) onseek(dragging)
		dragging = undefined
	}}
	onpointercancel={() => (dragging = undefined)}
	onkeydown={(e) => {
		if (e.key === 'ArrowRight') onseek(Math.min(duration, time + 5))
		if (e.key === 'ArrowLeft') onseek(Math.max(0, time - 5))
	}}
>
	<div class="track" class:loading-pulse={loading} bind:this={bar}>
		<div class="fill" style:width="{ratio * 100}%"></div>
		<div class="knob" style:left="{ratio * 100}%"></div>
	</div>
</div>
{#if inline}<span class="t">{clock(duration)}</span>{:else}<div class="times"><span>{clock(shown)}</span><span>-{clock(Math.max(0, duration - shown))}</span></div>{/if}
</div>

<style>
	.inline { display: flex; align-items: center; gap: 8px; }
	.inline .scrub { flex: 1; height: 16px; }
	.t { font-size: 11px; color: var(--text-2); font-variant-numeric: tabular-nums; min-width: 34px; text-align: center; }
	.inline .track { height: 4px; }
	.inline .fill { background: #fff; }
	.inline:hover .fill { background: var(--accent); }
	.scrub { height: 24px; display: flex; align-items: center; touch-action: none; cursor: pointer; }
	.track { position: relative; width: 100%; height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.32); }
	.dragging .track { height: 6px; }
	.fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: #fff; }
	.knob { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #fff; opacity: 0; transition: opacity 0.15s; }
	.dragging .knob, .scrub:hover .knob { opacity: 1; }
	.times { display: flex; justify-content: space-between; font-size: 11px; color: rgb(255 255 255 / 0.72); font-variant-numeric: tabular-nums; margin-top: 2px; }
</style>
