<script lang="ts">
	import { sheets, closeSheet } from '../lib/sheet.svelte.ts'
	import { drag } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'

	/* Il contenitore dei menu che salgono dal basso (SlideUpSheet.swift):
	 * velo scuro, maniglia, e si chiudono toccando fuori o trascinando giu'. */
	let offsets = $state<Record<number, number>>({})
</script>

{#each sheets as s (s.key)}
	{@const Component = s.component}
	<div class="layer" class:closing={s.closing}>
		<button class="veil" aria-label={t('Chiudi')} onclick={closeSheet}></button>
		<div
			class="panel"
			class:dragging={offsets[s.key] !== undefined}
			style:transform={offsets[s.key] ? `translateY(${offsets[s.key]}px)` : undefined}
			use:drag={{
				axis: 'y',
				// dalla maniglia e dalla testata del menu (.sheet-head), verso il basso
				canStart: (dy, _x, _y, target) => dy > 0 && !!target.closest('.grip, .sheet-head'),
				move: (dy) => {
					offsets[s.key] = Math.max(0, dy)
				},
				end: (dy, v) => {
					delete offsets[s.key]
					if (dy > 120 || v > 0.6) closeSheet()
				}
			}}
		>
			<div class="grip"></div>
			<Component {...s.props} />
		</div>
	</div>
{/each}

<style>
	.layer { position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; justify-content: flex-end; }
	.veil { position: absolute; inset: 0; background: rgb(0 0 0 / 0.6); animation: fade 0.25s var(--ease); }
	.panel {
		position: relative;
		max-height: 88%;
		display: flex;
		flex-direction: column;
		background: var(--sheet);
		border-radius: 16px 16px 0 0;
		padding-bottom: var(--safe-bottom);
		animation: up 0.3s var(--ease);
		transition: transform 0.25s var(--ease);
		width: 100%;
		max-width: 560px;
		margin: 0 auto;
		overflow: hidden;
	}
	.panel.dragging { transition: none; }
	.grip, .panel :global(.sheet-head) { touch-action: none; }
	.grip { width: 36px; height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.3); margin: 8px auto 4px; flex: none; }
	.closing .veil { opacity: 0; transition: opacity 0.25s; }
	.closing .panel { transform: translateY(100%) !important; }
	@keyframes up { from { transform: translateY(100%); } }
	/* sul computer una finestra al centro, non un pannello dal basso */
	:global(html.desktop) .layer { justify-content: center; align-items: center; }
	:global(html.desktop) .panel { max-width: 480px; max-height: 80vh; border-radius: 12px; animation: pop 0.2s var(--ease); padding-bottom: 0; }
	:global(html.desktop) .grip { display: none; }
	:global(html.desktop) .closing .panel { transform: scale(0.96) !important; opacity: 0; transition: transform 0.2s, opacity 0.2s; }
	@keyframes pop { from { transform: scale(0.96); opacity: 0; } }
	@keyframes fade { from { opacity: 0; } }
</style>
