<script lang="ts">
	import { saveSong } from '../lib/save.ts'
	import { keepSuggestion, rejectSuggestion } from '../lib/smart.ts'
	import { player, contextRoute } from '../lib/player.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { layout, togglePanel } from '../lib/layout.svelte.ts'
	import { openSongMenu, handleCollectionMenu } from '../lib/menus.ts'
	import type { Artist } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { artistCard, type ArtistCard } from '../lib/artistcard.ts'
	import CreditsCard from './CreditsCard.svelte'
	import NextCard from './NextCard.svelte'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import LyricsCard from './LyricsCard.svelte'
	import { nowCanvas, followPlayer } from '../lib/canvas.svelte.ts'

	/* Il pannello "in riproduzione" a destra, sul computer (la "Now playing
	 * view" di Spotify desktop): la sorgente, la copertina grande, il brano,
	 * l'anteprima del testo, l'artista e il prossimo in coda. L'artista lo
	 * chiede solo finche' il pannello e' aperto, come il player del telefono. */
	let { tint }: { tint: string } = $props()
	const song = $derived(player.current!)
	const liked = $derived(library.has(song))

	let artist = $state<ArtistCard>()
	$effect(() => {
		const id = song.artistId
		artist = undefined
		if (id) artistCard(id).then((a) => player.current?.artistId === id && (artist = a))
	})
	// with a Canvas the video fills the top of the panel, title over it, like
	// Spotify; shown once its first frame is there, the cover until then
	let canvasOn = $state(false)
	// over the Canvas the header is see-through; scrolled, it takes the panel's colour
	let scrolled = $state(false)
	$effect(() => {
		void nowCanvas.url
		canvasOn = false
	})
	const openContext = () => {
		const r = contextRoute(player.context)
		if (r) go(r)
	}
</script>

{#snippet titleRow()}
	<div class="title-row" role="presentation" oncontextmenu={(e) => (e.preventDefault(), openSongMenu(e, song))}>
		<div class="what">
			<button class="title ellipsis" onclick={() => song.albumId && go({ name: 'album', id: song.albumId })}>{song.title}</button>
			<button class="artist ellipsis" onclick={() => song.artistId && go({ name: 'artist', id: song.artistId })}>{#if player.suggested}<span class="smart-badge" title={t('Consigliato')}><Icon name="sparkle" size={10} /></span>{/if}{song.artist}</button>
		</div>
		{#if player.suggested}
			<button class="icon" onclick={rejectSuggestion} title={t('Togli dai consigli')}><Icon name="close" size={18} weight={2} /></button>
			<button class="icon" onclick={keepSuggestion} title={t('Aggiungi a {0}', player.context?.title ?? '')}><Icon name="add-circle" size={20} weight={1.7} /></button>
		{:else}
		<button class="icon" class:on={liked} onclick={() => saveSong(song)} title={liked ? t('Aggiungi alla playlist') : t('Aggiungi ai brani che ti piacciono')}>
			<Icon name={liked ? 'saved-circle' : 'add-circle'} size={20} weight={1.7} />
		</button>
		{/if}
	</div>
{/snippet}

<div class="now" class:with-canvas={canvasOn}>
	<div class="head" class:solid={scrolled}>
		<!-- come Spotify: chiudi il pannello, la sorgente, altro, allarga a tutta la finestra -->
		<button class="icon" onclick={() => togglePanel('now')} title={t('Chiudi')}><Icon name="panel-close" size={18} /></button>
		<button class="ctx ellipsis" onclick={openContext}>{player.context?.title || song.album}</button>
		<button class="icon" onclick={(e) => openSongMenu(e, song)} title={t('Altre opzioni per {0}', song.title)}><Icon name="more" size={16} /></button>
		<button class="icon" onclick={() => (layout.expanded = true)} title={t('Allarga')}><Icon name="expand" size={16} /></button>
	</div>
	<div class="scroll" onscroll={(e) => (scrolled = e.currentTarget.scrollTop > 8)}>
		{#if nowCanvas.url}
			<div class="canvas" role="presentation" class:on={canvasOn} oncontextmenu={(e) => (e.preventDefault(), openSongMenu(e, song))}>
				<video src={nowCanvas.url} use:followPlayer muted loop playsinline onloadeddata={() => (canvasOn = true)}></video>
				{#if canvasOn}{@render titleRow()}{/if}
			</div>
		{/if}
		{#if !canvasOn}
			<div class="cover" role="presentation" oncontextmenu={(e) => (e.preventDefault(), openSongMenu(e, song))}><Cover id={song.coverArt} size={600} radius="8px" /></div>
			{@render titleRow()}
		{/if}
		<LyricsCard {tint} onopen={() => togglePanel('lyrics')} />
		{#if artist}
			<button class="card about" onclick={() => go({ name: 'artist', id: artist!.id })} oncontextmenu={(e) => (e.preventDefault(), handleCollectionMenu(e, { kind: 'artist', value: { id: artist!.id, name: artist!.name, artistImageUrl: artist!.photo } as Artist }))}>
				<div class="photo" style:background-image={artist.photo ? `url("${artist.photo}")` : undefined}><span>{t("Informazioni sull'artista")}</span></div>
				<div class="pad">
					<p class="name">{artist.name}</p>
					<p class="sub">{artist.albumCount ? t('{0} uscite', artist.albumCount) : t('Artista')}</p>
					{#if artist.bio}<p class="bio">{artist.bio}</p>{/if}
				</div>
			</button>
		{/if}
		<CreditsCard {song} />
		<NextCard />
	</div>
</div>

<style>
	.now { height: 100%; display: flex; flex-direction: column; background: var(--base); border-radius: 8px; overflow: hidden; }
	.head { display: flex; align-items: center; gap: 4px; padding: 16px 12px 8px 8px; }
	.ctx { flex: 1; min-width: 0; text-align: left; font-size: 16px; font-weight: 700; }
	.ctx:hover { text-decoration: underline; }
	.icon { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; color: var(--text-2); flex: none; }
	.icon:hover { color: var(--text); background: rgb(255 255 255 / 0.08); }
	.icon.on { color: var(--accent); }
	.scroll { flex: 1; overflow-y: auto; padding: 8px 16px 16px; display: flex; flex-direction: column; gap: 16px; }
	.cover { flex: none; }
	/* the Canvas from the panel's top edge, under the header, to ~70% of the window */
	.now.with-canvas .head { position: absolute; top: 0; left: 0; right: 0; z-index: 2; text-shadow: 0 1px 6px rgb(0 0 0 / 0.5); }
	.now { position: relative; }
	.now.with-canvas .scroll { padding-top: 0; }
	.now.with-canvas .head.solid { background: var(--base); text-shadow: none; }
	.head { transition: background 0.2s; }
	.canvas { position: relative; flex: none; margin: 0 -16px; height: 0; overflow: hidden; }
	.canvas.on { height: auto; aspect-ratio: 9 / 16; max-height: 70vh; }
	.canvas video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
	.canvas::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(0 0 0 / 0.45), transparent 22%, transparent 55%, rgb(0 0 0 / 0.75)); pointer-events: none; }
	.canvas .title-row { position: absolute; left: 16px; right: 16px; bottom: 16px; z-index: 1; margin: 0; }
	.canvas .title { font-size: 32px; font-weight: 800; }
	.canvas .artist, .canvas .icon { color: rgb(255 255 255 / 0.85); }
	.title-row { display: flex; align-items: center; gap: 12px; margin-top: -4px; }
	.what { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
	.title { max-width: 100%; font-size: 24px; font-weight: 700; text-align: left; }
	.artist { max-width: 100%; font-size: 16px; color: var(--text-2); text-align: left; }
	.title:hover, .artist:hover { text-decoration: underline; }
	.artist:hover { color: var(--text); }
	.card { display: block; width: 100%; text-align: left; border-radius: 8px; overflow: hidden; background: var(--surface-highlight); }
	.pad { padding: 16px; }
	.photo { height: 200px; background: #333 center / cover; padding: 16px; }
	.photo span { font-size: 16px; font-weight: 700; text-shadow: 0 1px 4px rgb(0 0 0 / 0.6); }
	.name { font-size: 16px; font-weight: 700; }
	.sub { font-size: 14px; color: var(--text-2); }
	.bio { font-size: 14px; color: var(--text-2); margin-top: 10px; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
</style>
