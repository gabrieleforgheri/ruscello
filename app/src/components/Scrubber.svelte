<script lang="ts">
	import { clock } from '../lib/format.ts'
	/* La barra del tempo del player: si trascina, e mentre la si tiene il
	 * tempo mostrato segue il dito invece del brano. */
	let { time, duration, onseek }: { time: number; duration: number; onseek: (s: number) => void } = $props()
	let dragging = $state<number>()
	let bar: HTMLElement
	const shown = $derived(dragging ?? time)
	const ratio = $derived(duration ? Math.min(1, Math.max(0, shown / duration)) : 0)

	const at = (e: PointerEvent) => {
		const r = bar.getBoundingClientRect()
		return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration
	}
</script>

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
	<div class="track" bind:this={bar}>
		<div class="fill" style:width="{ratio * 100}%"></div>
		<div class="knob" style:left="{ratio * 100}%"></div>
	</div>
</div>
<div class="times"><span>{clock(shown)}</span><span>-{clock(Math.max(0, duration - shown))}</span></div>

<style>
	.scrub { height: 24px; display: flex; align-items: center; touch-action: none; cursor: pointer; }
	.track { position: relative; width: 100%; height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.32); }
	.dragging .track { height: 6px; }
	.fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: #fff; }
	.knob { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #fff; opacity: 0; transition: opacity 0.15s; }
	.dragging .knob, .scrub:hover .knob { opacity: 1; }
	.times { display: flex; justify-content: space-between; font-size: 11px; color: rgb(255 255 255 / 0.72); font-variant-numeric: tabular-nums; margin-top: 2px; }
</style>
