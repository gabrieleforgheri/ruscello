<script lang="ts">
	import { t } from '../lib/i18n.ts'

	/* The drag handle on the edge of a desktop side panel, like Spotify's:
	 * drag to resize, double-click to fit, arrows from the keyboard. The
	 * parent keeps the width; this only reports how far the pointer went. */
	let { onstart, onmove, onend, onfit }: { onstart: () => void; onmove: (dx: number) => void; onend: () => void; onfit: () => void } = $props()
	let x0: number | undefined = $state()

	function down(e: PointerEvent) {
		if (e.button !== 0) return
		e.preventDefault()
		;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
		x0 = e.clientX
		onstart()
	}
	function up() {
		if (x0 === undefined) return
		x0 = undefined
		onend()
	}
	function key(e: KeyboardEvent) {
		const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0
		if (!d) return
		e.preventDefault()
		onstart()
		onmove(d)
		onend()
	}
</script>

<!-- a focusable separator is ARIA's window splitter; Svelte's a11y check does not know it -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="resizer"
	class:active={x0 !== undefined}
	role="separator"
	aria-orientation="vertical"
	aria-label={t('Ridimensiona')}
	tabindex="0"
	title={t('Trascina per ridimensionare, doppio clic per adattare')}
	onpointerdown={down}
	onpointermove={(e) => x0 !== undefined && onmove(e.clientX - x0)}
	onpointerup={up}
	onpointercancel={up}
	ondblclick={onfit}
	onkeydown={key}
></div>

<style>
	.resizer { position: relative; z-index: 3; width: 12px; cursor: col-resize; touch-action: none; outline: none; }
	.resizer::after { content: ''; position: absolute; top: 8px; bottom: 8px; left: 5px; width: 2px; border-radius: 1px; background: rgb(255 255 255 / 0.3); opacity: 0; transition: opacity 0.15s; }
	.resizer:hover::after, .resizer:focus-visible::after, .active::after { opacity: 1; }
	.active::after { background: rgb(255 255 255 / 0.6); }
</style>
