<script lang="ts">
	import type { Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { drag } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Equalizer from './Equalizer.svelte'
	import SongActions from './SongActions.svelte'

	/* Una riga brano (SongRow.swift). Scorrendola a destra va in fondo alla
	 * coda, a sinistra subito dopo il brano in corso (SwipeToQueue.swift). */
	let {
		song,
		look = 'art',
		rank,
		save = false,
		onplay,
		playlist
	}: {
		song: Song
		look?: 'plain' | 'art' | 'ranked'
		rank?: number
		/** il cerchio "salva" al posto del cuoricino (pagina album) */
		save?: boolean
		onplay: () => void
		/** nel menu: "Rimuovi da questa playlist" */
		playlist?: { id: string; index: number; onremove: () => void }
	} = $props()

	const current = $derived(player.current?.id === song.id)
	const liked = $derived(library.has(song.id))
	const secondary = $derived(look === 'plain' || !song.album || song.album === song.title ? (song.artist ?? '') : [song.artist, song.album].filter(Boolean).join(' • '))

	const THRESHOLD = 64
	let dx = $state(0)
	let settling = $state(false)
</script>

<div class="wrap">
	{#if dx > 4}<span class="hint left" style:opacity={Math.min(1, dx / THRESHOLD)}><Icon name="queue" size={20} /></span>{/if}
	{#if dx < -4}<span class="hint right" style:opacity={Math.min(1, -dx / THRESHOLD)}><Icon name="queue" size={20} /></span>{/if}
	<div
		class="row"
		class:settling
		role="button"
		tabindex="0"
		style:transform={dx ? `translateX(${dx}px)` : undefined}
		onclick={onplay}
		onkeydown={(e) => e.key === 'Enter' && onplay()}
		use:drag={{
			axis: 'x',
			// il bordo sinistro e' del gesto indietro
			canStart: (_d, x) => x > 28,
			move: (d) => {
				settling = false
				// oltre la soglia la riga fa resistenza
				dx = Math.abs(d) <= THRESHOLD ? d : Math.sign(d) * (THRESHOLD + (Math.abs(d) - THRESHOLD) * 0.25)
			},
			end: (d, v) => {
				settling = true
				if (Math.abs(d) >= THRESHOLD || Math.abs(v) > 0.8) {
					player.enqueue([song], d > 0 ? 'last' : 'next')
					toast(d > 0 ? t('Aggiunto alla coda') : t('Riproduci dopo'))
					dx = Math.sign(d) * THRESHOLD
					setTimeout(() => (dx = 0), 200)
				} else dx = 0
			}
		}}
	>
		{#if look === 'ranked'}
			<span class="rank">{rank}</span>
			<div class="art small"><Cover id={song.coverArt} size={120} /></div>
		{:else if look === 'art'}
			<div class="art"><Cover id={song.coverArt} size={120} /></div>
		{/if}
		<div class="text">
			<p class="title ellipsis" class:current>
				{#if current && player.playing && look === 'plain'}<Equalizer />{/if}{song.title}
			</p>
			<p class="sub ellipsis">
				{#if downloads.has(song.id)}<span class="badge"><Icon name="downloaded" size={12} /></span>{/if}
				{#if liked && !save}<span class="badge"><Icon name="heart-fill" size={11} /></span>{/if}
				{#if song.explicitStatus === 'explicit'}<span class="e">E</span>{/if}
				{secondary}
			</p>
		</div>
		{#if save}
			<button class="icon press" class:on={liked} onclick={(e) => (e.stopPropagation(), library.toggle({ kind: 'song', value: song }))} aria-label={liked ? t('Rimuovi dai brani che ti piacciono') : t('Aggiungi ai brani che ti piacciono')}>
				<Icon name={liked ? 'saved-circle' : 'add-circle'} size={22} weight={1.6} />
			</button>
		{/if}
		<button class="icon more" onclick={(e) => (e.stopPropagation(), openSheet(SongActions, { song, playlist }))} aria-label={t('Altre opzioni per {0}', song.title)}>
			<Icon name="more" size={18} />
		</button>
	</div>
</div>

<style>
	.wrap { position: relative; overflow: hidden; }
	.hint { position: absolute; top: 50%; transform: translateY(-50%); color: var(--accent); }
	.left { left: 12px; }
	.right { right: 12px; transform: translateY(-50%) scaleX(-1); }
	.row { position: relative; display: flex; align-items: center; gap: 12px; padding: 7px var(--pad); min-height: 56px; background: transparent; touch-action: pan-y; cursor: pointer; }
	.row.settling { transition: transform 0.35s var(--ease); }
	.row:active { background: rgb(255 255 255 / 0.04); }
	.art { width: var(--row-art); flex: none; }
	.art.small { width: 40px; }
	.rank { width: 16px; text-align: center; font-size: 13px; color: var(--text-2); font-variant-numeric: tabular-nums; flex: none; }
	.text { flex: 1; min-width: 0; }
	.title { font-size: 16px; display: flex; align-items: center; gap: 6px; }
	.title.current { color: var(--accent); }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 2px; display: flex; align-items: center; gap: 5px; }
	.badge { color: var(--accent); display: inline-flex; flex: none; }
	.e { flex: none; font-size: 9px; font-weight: 700; line-height: 1; padding: 2px 4px; border-radius: 2px; background: var(--text-2); color: var(--base); }
	.icon { width: 32px; height: 44px; display: grid; place-items: center; color: var(--text-2); flex: none; }
	.icon.on { color: var(--accent); }
	.more { margin-right: -8px; }
</style>
