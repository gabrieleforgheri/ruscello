<script lang="ts">
	import { player, contextRoute } from '../lib/player.svelte.ts'
	import { nowLyrics } from '../lib/lyrics.svelte.ts'
	import { nowCanvas, followPlayer } from '../lib/canvas.svelte.ts'
	import { artistCard, type ArtistCard } from '../lib/artistcard.ts'
	import { layout } from '../lib/layout.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSongMenu, handleCollectionMenu } from '../lib/menus.ts'
	import type { Artist } from '../lib/subsonic.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import LyricsFull from './LyricsFull.svelte'
	import CreditsCard from './CreditsCard.svelte'
	import NextCard from './NextCard.svelte'

	/* "In riproduzione" allargato a tutta la finestra, sul computer (il tasto
	 * con le frecce nel pannello a destra, come Spotify). Like Spotify's: view
	 * buttons top right (cover, Canvas, artist, lyrics; a missing one is off),
	 * the chosen one centred, Credits and Next in queue below. It starts on the
	 * Canvas when the track has one, else the cover; a chosen view stays across
	 * tracks and falls back to the cover when the track lacks it. Esc or the
	 * inward arrows close it. The player bar stays below. */
	type View = 'cover' | 'canvas' | 'artist' | 'lyrics'
	let { tint }: { tint: string } = $props()
	const song = $derived(player.current)
	const hasLyrics = $derived(!!nowLyrics.value?.line?.length)
	let chosen = $state<View>()
	const view = $derived.by((): View => {
		if (chosen === 'lyrics' && hasLyrics) return 'lyrics'
		if (chosen === 'artist' && song?.artistId) return 'artist'
		if (chosen === 'cover') return 'cover'
		return nowCanvas.url ? 'canvas' : 'cover'
	})
	const VIEWS: [View, string, 'album' | 'video' | 'artist' | 'mic'][] = [
		['cover', t('Copertina'), 'album'],
		['canvas', t('Canvas'), 'video'],
		['artist', t('Artista'), 'artist'],
		['lyrics', t('Testo'), 'mic']
	]
	const available = (v: View) => (v === 'canvas' ? !!nowCanvas.url : v === 'lyrics' ? hasLyrics : v === 'artist' ? !!song?.artistId : true)

	let artist = $state<ArtistCard>()
	$effect(() => {
		const id = song?.artistId
		artist = undefined
		if (id && view === 'artist') artistCard(id).then((a) => player.current?.artistId === id && (artist = a))
	})

	let full = $state(!!document.fullscreenElement)
	const close = () => {
		if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
		layout.expanded = false
	}
	const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {})
	const openContext = () => {
		const r = contextRoute(player.context)
		if (r) (close(), go(r))
	}
	// senza brano non c'e' niente da allargare
	$effect(() => {
		if (!song) layout.expanded = false
	})
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />
<svelte:document onfullscreenchange={() => (full = !!document.fullscreenElement)} />

{#if song}
	<div class="expanded" style:background={tint}>
		<div class="top">
			<button class="ctx ellipsis" onclick={openContext}>{player.context?.title || song.album}</button>
			{#each VIEWS as [v, label, icon]}
				<button class="icon view" class:on={view === v} disabled={!available(v)} onclick={() => (chosen = v)} title={label} aria-pressed={view === v}>
					<Icon name={icon} size={18} />{#if view === v}<i class="dot"></i>{/if}
				</button>
			{/each}
			<span class="sep"></span>
			<button class="icon" onclick={(e) => openSongMenu(e, song)} title={t('Altre opzioni per {0}', song.title)}><Icon name="more" size={18} /></button>
			<button class="icon" onclick={toggleFull} title={full ? t('Esci da schermo intero') : t('Schermo intero')}><Icon name={full ? 'collapse' : 'fullscreen'} size={18} /></button>
			<button class="icon" onclick={close} title={t('Riduci')}><Icon name="collapse" size={18} /></button>
		</div>
		{#if view === 'lyrics'}
			<div class="lyrics"><LyricsFull {tint} embedded big /></div>
		{:else}
			<div class="body">
				<div class="stage" role="presentation" oncontextmenu={(e) => (e.preventDefault(), openSongMenu(e, song))}>
					{#if view === 'canvas' && nowCanvas.url}
						{#key nowCanvas.url}<video class="canvas" src={nowCanvas.url} use:followPlayer muted loop playsinline></video>{/key}
					{:else if view === 'artist'}
						<button class="artist" onclick={() => { close(); go({ name: 'artist', id: song.artistId! }) }} oncontextmenu={(e) => (e.preventDefault(), e.stopPropagation(), handleCollectionMenu(e, { kind: 'artist', value: { id: song.artistId!, name: artist?.name ?? song.artist, artistImageUrl: artist?.photo } as Artist }))} style:background-image={artist?.photo ? `url("${artist.photo}")` : undefined}>
							<span class="aname">{artist?.name ?? song.artist}</span>
						</button>
					{:else}
						<div class="art"><Cover id={song.coverArt} size={600} radius="8px" /></div>
					{/if}
				</div>
				{#if view === 'artist' && artist?.bio}<p class="bio">{artist.bio}</p>{/if}
				<div class="cards">
					<CreditsCard {song} />
					<NextCard />
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.expanded { position: fixed; top: 0; left: 0; right: 0; bottom: var(--bar-h, 72px); z-index: 40; display: flex; flex-direction: column; border-radius: 0 0 8px 8px; overflow: hidden; animation: grow 0.25s var(--ease); }
	@keyframes grow { from { opacity: 0; transform: scale(0.98); } }
	.expanded::before { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(0 0 0 / 0.35), transparent 30%); pointer-events: none; }
	.top { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 16px 24px 0; }
	.ctx { flex: 1; min-width: 0; text-align: left; font-size: 16px; font-weight: 700; }
	.ctx:hover { text-decoration: underline; }
	.icon { position: relative; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%; color: rgb(255 255 255 / 0.8); flex: none; }
	.icon:hover:not(:disabled) { color: #fff; background: rgb(255 255 255 / 0.12); }
	.icon:disabled { opacity: 0.35; cursor: default; }
	.view.on { color: #fff; background: rgb(255 255 255 / 0.16); }
	.dot { position: absolute; bottom: 2px; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: currentColor; }
	.sep { width: 1px; height: 24px; margin: 0 8px; background: rgb(255 255 255 / 0.25); }
	.lyrics { position: relative; flex: 1; min-height: 0; }
	/* the media fills the window above the cards, whose tops peek at the bottom like Spotify's */
	.body { position: relative; flex: 1; min-height: 0; overflow-y: auto; padding: 24px 48px 32px; }
	.stage { height: calc(100vh - var(--bar-h, 72px) - 180px); min-height: 240px; display: flex; justify-content: center; }
	.art { height: 100%; aspect-ratio: 1; max-width: 100%; box-shadow: 0 16px 48px rgb(0 0 0 / 0.5); }
	.canvas { height: 100%; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 8px; background: #000; box-shadow: 0 16px 48px rgb(0 0 0 / 0.5); }
	.artist { height: 100%; aspect-ratio: 16 / 9; max-width: 100%; border-radius: 8px; background: #333 center / cover; display: flex; align-items: flex-end; padding: 24px; box-shadow: 0 16px 48px rgb(0 0 0 / 0.5); }
	.aname { font-size: clamp(32px, 5vw, 64px); font-weight: 800; letter-spacing: -0.03em; text-shadow: 0 2px 12px rgb(0 0 0 / 0.6); }
	.artist:hover .aname { text-decoration: underline; }
	.bio { max-width: 900px; margin: 20px auto 0; font-size: 16px; line-height: 1.55; color: rgb(255 255 255 / 0.85); }
	.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px; max-width: 1400px; margin: 24px auto 0; }
	.cards :global(.credits), .cards :global(.card) { background: rgb(0 0 0 / 0.3); padding: 24px; }
</style>
