<script lang="ts">
	import { api, type Album } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { back } from '../lib/router.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import Cover from '../components/Cover.svelte'
	import Icon from '../components/Icon.svelte'

	let { id }: { id: string } = $props()
	const album = $derived(api<{ album: Album }>('getAlbum', { id }).then((r) => r.album))
	const context = $derived(`album:${id}`)
	const playingHere = $derived(player.context === context && player.playing)

	function playAll(a: Album) {
		if (player.context === context) player.toggle()
		else player.playList(a.song ?? [], 0, context)
	}
</script>

<div class="page">
	<button class="back" onclick={back} aria-label={t('Indietro')}><Icon name="back" /></button>
	{#await album then a}
		<header>
			<div class="art"><Cover id={a.coverArt} size={600} alt={a.name} /></div>
			<h1>{a.name}</h1>
			<p class="artist">{a.artist}</p>
			<p class="meta">{t('Album')}{a.year ? ` • ${a.year}` : ''} • {tn(a.song?.length ?? 0, '1 brano', '{0} brani')}</p>
			<button class="play" onclick={() => playAll(a)} aria-label={playingHere ? t('Metti in pausa') : t('Riproduci')}><Icon name={playingHere ? 'pause' : 'play'} size={24} /></button>
		</header>
		<ol>
			{#each a.song ?? [] as song, i (song.id)}
				<li>
					<button class="row" class:now={player.current?.id === song.id} onclick={() => player.playList(a.song ?? [], i, context)}>
						<span class="title ellipsis">{song.title}</span>
						<span class="sub ellipsis">{song.artist}</span>
					</button>
				</li>
			{/each}
		</ol>
	{/await}
</div>

<style>
	.page { padding-top: calc(var(--safe-top) + 8px); background: linear-gradient(#3a3a3a 0, var(--base) 380px); min-height: 100%; }
	.back { width: 44px; height: 44px; display: grid; place-items: center; margin-left: 4px; }
	header { position: relative; padding: 0 var(--pad) 12px; }
	.art { width: min(62vw, 260px); margin: 0 auto 20px; box-shadow: 0 8px 24px rgb(0 0 0 / 0.5); }
	h1 { font-size: 24px; font-weight: 700; line-height: 1.15; }
	.artist { margin-top: 8px; font-size: 13px; font-weight: 700; }
	.meta { margin-top: 4px; font-size: 13px; color: var(--text-2); }
	.play { position: absolute; right: var(--pad); bottom: 0; width: 56px; height: 56px; border-radius: 50%; background: var(--accent); color: #000; display: grid; place-items: center; }
	.play:active { transform: scale(0.95); }
	ol { list-style: none; margin: 0; padding: 8px 0 0; }
	.row { width: 100%; display: flex; flex-direction: column; text-align: left; padding: 7px var(--pad); }
	.row:active { background: var(--surface-highlight); }
	.title { font-size: 16px; }
	.now .title { color: var(--accent); }
	.sub { font-size: 13px; color: var(--text-2); }
</style>
