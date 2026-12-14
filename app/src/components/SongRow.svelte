<script lang="ts">
	import { saveSong } from '../lib/save.ts'
	import type { Song } from '../lib/subsonic.ts'
	import { blocked } from '../lib/explicit.svelte.ts'
	import { isHiddenIn } from '../lib/hidden.svelte.ts'
	import { player } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { downloads } from '../lib/offline.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { drag } from '../lib/gestures.ts'
	import { lang, t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Equalizer from './Equalizer.svelte'
	import SongActions from './SongActions.svelte'
	import { layout } from '../lib/layout.svelte.ts'
	import { clock } from '../lib/format.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSongMenu } from '../lib/menus.ts'

	/* Una riga brano (SongRow.swift). Scorrendola a destra va in fondo alla
	 * coda, a sinistra subito dopo il brano in corso (SwipeToQueue.swift). */
	let {
		song,
		look = 'art',
		rank,
		save = false,
		onplay,
		playlist,
		index,
		plays,
		suggest,
		select,
		list,
		match = false
	}: {
		song: Song
		look?: 'plain' | 'art' | 'ranked'
		rank?: number
		/** il cerchio "salva" al posto del cuoricino (pagina album) */
		save?: boolean
		onplay: () => void
		/** nel menu: "Rimuovi da questa playlist" */
		playlist?: { id: string; index: number; onremove: () => void }
		/** sul computer: il numero nella prima colonna */
		index?: number
		/** gli ascolti su Spotify, nei popolari di un artista: al posto dell'album, come Spotify */
		plays?: number
		/** un consiglio dello Smart Shuffle in una pagina: quadratino verde, "+" e "-" al posto del menu */
		/** a recommendation: "+" adds it; with `onremove` it is a Smart Shuffle pick (sparkle, "−") */
		suggest?: { onadd: () => void; onremove?: () => void }
		/** the album or playlist (not one's own) the row is in: "Hide song" there, like Spotify */
		list?: { id: string; title: string }
		/** on the computer: the row of a list with a selection (lib/selection.svelte.ts);
		 *  a click selects, a double-click or the play in place of the number plays */
		select?: { on: boolean; click: (e: MouseEvent) => void; menu: (e: MouseEvent) => void; drag: (e: DragEvent) => void }
		/** in search: found by its lyrics on Spotify, "Lyrics match" like Spotify */
		match?: boolean
	} = $props()
	const menu = (e?: MouseEvent) => {
		if (layout.desktop && e) return openSongMenu(e, song, { playlist, list })
		openSheet(SongActions, { song, playlist, list })
	}
	const off = $derived(blocked(song) || isHiddenIn(list?.id, song.id))

	const current = $derived(player.current?.id === song.id)
	const dl = $derived(downloads.songState(song.id))
	const liked = $derived(library.has(song))
	const secondary = $derived(plays ? plays.toLocaleString(lang) : look === 'plain' || !song.album || song.album === song.title ? (song.artist ?? '') : [song.artist, song.album].filter(Boolean).join(' • '))

	const THRESHOLD = 64
	let dx = $state(0)
	let settling = $state(false)
</script>

<!-- scaricato (freccia verde), in download (cerchio che gira) o in attesa (freccia grigia), come Spotify -->
{#snippet faces()}
	{@const by = song.blendBy ?? (song.jamBy ? [song.jamBy] : [])}
	{#if by.length}<span class="faces" title={by.map((p) => p.name).join(' + ')}>{#each by as p (p.name)}{#if p.avatar}<img src={p.avatar} alt="" />{:else}<i>{p.name.slice(0, 1).toUpperCase()}</i>{/if}{/each}</span>{/if}
{/snippet}

{#snippet dlBadge()}
	{#if dl === 'done'}<span class="badge" role="img" aria-label={t('Scaricato')} title={t('Scaricato')}><Icon name="downloaded" size={12} /></span>
	{:else if dl === 'downloading'}<span class="spin" role="img" aria-label={t('Download in corso')} title={t('Download in corso')}></span>
	{:else if dl === 'queued'}<span class="badge wait" role="img" aria-label={t('In attesa di download')} title={t('In attesa di download')}><Icon name="download" size={12} weight={2} /></span>{/if}
{/snippet}

{#if layout.desktop}
	<!-- sul computer: colonne come Spotify desktop; il numero diventa play al
	     passaggio del mouse, il tasto destro apre il menu -->
	<div
		class="drow"
		class:blocked={off}
		class:current
		class:selected={select?.on}
		class:withplays={plays !== undefined}
		role="button"
		tabindex="0"
		draggable={!!select}
		onclick={(e) => (select ? select.click(e) : onplay())}
		ondblclick={(e) => select && !(e.target as Element).closest('button') && onplay()}
		onkeydown={(e) => e.key === 'Enter' && onplay()}
		oncontextmenu={(e) => (e.preventDefault(), select ? select.menu(e) : menu(e))}
		ondragstart={(e) => select?.drag(e)}
	>
		<span class="num">
			{#if current && player.playing}<span class="eq"><Equalizer /></span>{:else}<span class="n">{rank ?? index ?? ''}</span>{/if}
			<button class="hover" tabindex="-1" onclick={(e) => (e.stopPropagation(), current ? player.toggle() : onplay())} aria-label={current && player.playing ? t('Metti in pausa') : t('Riproduci')}><Icon name={current && player.playing ? 'pause' : 'play'} size={14} /></button>
		</span>
		<div class="dtitle">
			{#if look !== 'plain'}<div class="dart"><Cover id={song.coverArt} size={120} /></div>{/if}
			<div class="text">
				<p class="title ellipsis" class:current>{song.title}</p>
				<p class="sub ellipsis">
					{@render dlBadge()}
					{#if suggest?.onremove}<span class="smart-badge" title={t('Consigliato')}><Icon name="sparkle" size={9} /></span>{/if}
					{#if song.explicitStatus === 'explicit'}<span class="e">E</span>{/if}
					{@render faces()}{#if song.artistId}<button class="link" onclick={(e) => (e.stopPropagation(), go({ name: 'artist', id: song.artistId! }))}>{song.artist}</button>{:else}{song.artist}{/if}{#if match} • {t('Corrispondenza nel testo')}{/if}
				</p>
			</div>
		</div>
		<!-- a popular song with few plays keeps its column, empty, like Spotify -->
		{#if plays !== undefined}<span class="dplays">{plays ? plays.toLocaleString(lang) : ''}</span>
		{:else if look === 'art' && song.album}
			<button class="dalbum link ellipsis" onclick={(e) => (e.stopPropagation(), song.albumId && go({ name: 'album', id: song.albumId }))}>{song.album}</button>
		{:else}<span class="dalbum"></span>{/if}
		{#if suggest}
			<button class="icon dsave sug" class:always={!suggest.onremove} onclick={(e) => (e.stopPropagation(), suggest.onadd())} title={t('Aggiungi')}><Icon name="add-circle" size={17} weight={1.7} /></button>
			<span class="dur">{song.duration ? clock(song.duration) : ''}</span>
			<button class="icon dmore sug" disabled={!suggest.onremove} style:visibility={suggest.onremove ? undefined : 'hidden'} onclick={(e) => (e.stopPropagation(), suggest.onremove?.())} title={t('Togli dai consigli')}><Icon name="minus-circle" size={17} weight={1.7} /></button>
		{:else}
		<button class="icon dsave" class:on={liked} onclick={(e) => (e.stopPropagation(), saveSong(song))} title={liked ? t('Aggiungi alla playlist') : t('Aggiungi ai brani che ti piacciono')}>
			<Icon name={liked ? 'saved-circle' : 'add-circle'} size={17} weight={1.7} />
		</button>
		<span class="dur">{song.duration ? clock(song.duration) : ''}</span>
		<button class="icon dmore" onclick={(e) => (e.stopPropagation(), select ? select.menu(e) : menu(e))} title={t('Altre opzioni per {0}', song.title)}><Icon name="more" size={16} /></button>
		{/if}
	</div>
{:else}
<div class="wrap">
	{#if dx > 4}<span class="hint left" style:opacity={Math.min(1, dx / THRESHOLD)}><Icon name="queue" size={20} /></span>{/if}
	{#if dx < -4}<span class="hint right" style:opacity={Math.min(1, -dx / THRESHOLD)}><Icon name="queue" size={20} /></span>{/if}
	<div
		class="row"
		class:blocked={off}
		class:settling
		role="button"
		tabindex="0"
		style:transform={dx ? `translateX(${dx}px)` : undefined}
		onclick={onplay}
		onkeydown={(e) => e.key === 'Enter' && onplay()}
		oncontextmenu={(e) => (e.preventDefault(), menu(e))}
		use:drag={{
			axis: 'x',
			// il bordo sinistro e' del gesto indietro
			canStart: (_d, x) => x > 28 && !layout.desktop,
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
				{@render dlBadge()}
				{#if suggest?.onremove}<span class="smart-badge" title={t('Consigliato')}><Icon name="sparkle" size={9} /></span>{/if}
				{#if liked && !save && !suggest}<span class="badge"><Icon name="heart-fill" size={11} /></span>{/if}
				{#if song.explicitStatus === 'explicit'}<span class="e">E</span>{/if}
				{@render faces()}{secondary}{#if match} • {t('Corrispondenza nel testo')}{/if}
			</p>
		</div>
		{#if save}
			<button class="icon press" class:on={liked} onclick={(e) => (e.stopPropagation(), saveSong(song))} aria-label={liked ? t('Aggiungi alla playlist') : t('Aggiungi ai brani che ti piacciono')}>
				<Icon name={liked ? 'saved-circle' : 'add-circle'} size={22} weight={1.6} />
			</button>
		{/if}
		{#if suggest}
			<button class="icon sug" onclick={(e) => (e.stopPropagation(), suggest.onadd())} aria-label={t('Aggiungi')}><Icon name="add-circle" size={24} weight={1.5} /></button>
			{#if suggest.onremove}<button class="icon sug" onclick={(e) => (e.stopPropagation(), suggest.onremove?.())} aria-label={t('Togli dai consigli')}><Icon name="minus-circle" size={24} weight={1.5} /></button>{/if}
		{:else}
		<button class="icon more" onclick={(e) => (e.stopPropagation(), menu())} aria-label={t('Altre opzioni per {0}', song.title)}>
			<Icon name="more" size={18} />
		</button>
		{/if}
	</div>
</div>
{/if}

<style>
	.faces { display: inline-flex; vertical-align: -3px; margin-right: 5px; }
	.faces img, .faces i { width: 16px; height: 16px; border-radius: 50%; object-fit: cover; background: var(--surface-highlight); font-weight: 700; font-size: 9px; line-height: 16px; font-style: normal; text-align: center; color: var(--text-1); box-shadow: 0 0 0 1.5px var(--bg, #121212); }
	.faces > * + * { margin-left: -5px; }
	.blocked { opacity: 0.4; }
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
	.badge.wait { color: var(--text-2); }
	.spin { flex: none; width: 11px; height: 11px; border-radius: 50%; border: 1.6px solid rgb(255 255 255 / 0.25); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	/* col movimento ridotto la regola generale porta le animazioni a 0,01 ms, e un
	   giro infinito cosi' corto sfarfalla: meglio un cerchio fermo mezzo verde */
	@media (prefers-reduced-motion: reduce) { .spin { animation: none; border-right-color: var(--accent); } }
	.e { flex: none; font-size: 9px; font-weight: 700; line-height: 1; padding: 2px 4px; border-radius: 2px; background: var(--text-2); color: var(--base); }
	.icon { width: 32px; height: 44px; display: grid; place-items: center; color: var(--text-2); flex: none; }
	.icon.on { color: var(--accent); }
	.more { margin-right: -8px; }
	.drow { display: grid; grid-template-columns: 32px minmax(0, 4fr) minmax(0, 3fr) 32px 52px 32px; align-items: center; gap: 12px; height: 56px; margin: 0 8px; padding: 0 16px 0 8px; border-radius: 4px; cursor: default; }
	.drow:hover { background: rgb(255 255 255 / 0.07); }
	.num { position: relative; display: grid; place-items: center; color: var(--text-2); font-size: 15px; font-variant-numeric: tabular-nums; }
	.num .hover { display: none; color: var(--text); }
	.drow:hover .num .n, .drow:hover .num .eq, .drow.selected .num .n, .drow.selected .num .eq { display: none; }
	.drow:hover .num .hover, .drow.selected .num .hover { display: grid; }
	.drow.selected { background: rgb(255 255 255 / 0.15); }
	.drow.selected .dmore { opacity: 1; }
	.drow.current .n { color: var(--accent); }
	.dtitle { display: flex; align-items: center; gap: 12px; min-width: 0; }
	.dart { width: 40px; flex: none; }
	.dalbum { font-size: 14px; color: var(--text-2); text-align: left; }
	.link:hover { color: var(--text); text-decoration: underline; }
	.dsave, .dmore { opacity: 0; }
	.dsave.on, .dsave.always { opacity: 1; }
	.drow:hover .dsave, .drow:hover .dmore { opacity: 1; }
	/* the plays where the album would be, like Spotify */
	.dplays { font-size: 14px; color: var(--text-2); font-variant-numeric: tabular-nums; }
	.dur { font-size: 14px; color: var(--text-2); font-variant-numeric: tabular-nums; text-align: right; }
	.icon:hover { color: var(--text); }
	/* colonna centrale stretta (pannelli aperti su uno schermo piccolo): via l'album */
	@container (max-width: 620px) {
		.drow { grid-template-columns: 32px minmax(0, 1fr) 32px 52px 32px; }
		.dalbum { display: none; }
		.drow.withplays { grid-template-columns: 32px minmax(0, 1fr) auto 32px 52px 32px; }
	}
	.sug { color: var(--text); }
	.sub .smart-badge { margin-right: 0; }
</style>
