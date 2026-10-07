<script lang="ts" module>
	// the sheet is this same component with `full`
	import CreditsSheet from './CreditsCard.svelte'
	type Credits = { people: { name: string; roles: string[] }[]; sources: string[] }
	const cache = new Map<string, Promise<Credits>>()
	const load = (id: string) => {
		if (!cache.has(id))
			cache.set(
				id,
				fetch(`/app/api/brano/${encodeURIComponent(id)}/crediti`, { credentials: 'same-origin' })
					.then((r) => (r.ok ? r.json() : { people: [], sources: [] }))
					.catch(() => (cache.delete(id), { people: [], sources: [] }))
			)
		return cache.get(id)!
	}
</script>

<script lang="ts">
	import type { Song } from '../lib/subsonic.ts'
	import { openSheet, closeSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'

	/* "Credits" as in Spotify desktop: who performs, wrote and produced the
	 * track (src/spotify.ts). The card shows the first three, "Show all" opens
	 * the whole list with the sources in a sheet (`full`). Hidden when Spotify
	 * has nothing. The main artist's name opens their page. */
	let { song, full = false }: { song: Song; full?: boolean } = $props()
	let credits = $state<Credits>()
	$effect(() => {
		const id = song.id
		credits = undefined
		load(id).then((c) => song.id === id && (credits = c))
	})

	const ROLES: Record<string, string> = {
		'main artist': t('Artista principale'),
		'featured artist': t('Artista ospite'),
		performer: t('Interprete'),
		writer: t('Autore del brano'),
		lyricist: t('Autore del testo'),
		composer: t('Compositore'),
		producer: t('Produttore'),
		vocal: t('Voce'),
		'mixing engineer': t('Tecnico del mix'),
		'mastering engineer': t('Tecnico del mastering')
	}
	const role = (r: string) => ROLES[r] ?? r.charAt(0).toUpperCase() + r.slice(1)
	const shown = $derived(full ? (credits?.people ?? []) : (credits?.people ?? []).slice(0, 3))
	const isMain = (name: string) => !!song.artistId && song.artist?.toLowerCase().startsWith(name.toLowerCase())
	function openArtist() {
		if (full) closeSheet()
		go({ name: 'artist', id: song.artistId! })
	}
</script>

{#if credits?.people.length}
	<div class="credits" class:full>
		<div class="head" class:sheet-head={full}>
			<span>{t('Crediti')}</span>
			{#if !full && (credits.people.length > 3 || credits.sources.length)}
				<button onclick={() => openSheet(CreditsSheet, { song, full: true })}>{t('Mostra tutto')}</button>
			{/if}
		</div>
		{#if full}<p class="song ellipsis">{song.title} · {song.artist}</p>{/if}
		<ul>
			{#each shown as p (p.name)}
				<li>
					{#if isMain(p.name)}<button class="name link" onclick={openArtist}>{p.name}</button>{:else}<p class="name">{p.name}</p>{/if}
					<p class="roles">{p.roles.map(role).join(' • ')}</p>
				</li>
			{/each}
		</ul>
		{#if full && credits.sources.length}
			<p class="sources"><b>{t('Fonti')}</b><br />{credits.sources.join(', ')}</p>
		{/if}
	</div>
{:else if full && credits}
	<div class="sheet-head none"><p>{t('Spotify non ha crediti per questo brano.')}</p></div>
{/if}

<style>
	.none { padding: 24px; text-align: center; color: var(--text-2); font-size: 14px; }
	.credits { border-radius: 8px; background: var(--surface-highlight); padding: 16px; }
	.credits.full { background: none; border-radius: 0; padding: 12px 20px 20px; overflow-y: auto; }
	.head { display: flex; justify-content: space-between; align-items: center; font-size: 16px; font-weight: 700; margin-bottom: 12px; }
	.full .head { font-size: 20px; padding-top: 4px; margin-bottom: 2px; }
	.head button { font-size: 14px; color: var(--text-2); }
	.head button:hover { color: var(--text); text-decoration: underline; }
	.song { font-size: 13px; color: var(--text-2); margin-bottom: 12px; }
	ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
	.name { font-size: 16px; text-align: left; }
	.link:hover { text-decoration: underline; }
	.roles { font-size: 14px; color: var(--text-2); margin-top: 2px; }
	.sources { margin-top: 20px; font-size: 13px; color: var(--text-2); line-height: 1.5; }
	.sources b { color: var(--text); }
</style>
